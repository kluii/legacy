/**
 * The ONE error shape for the entire API (docs/03, Global Constraints):
 *   { error: string, hint: string }
 * `hint` MUST be a human/agent-readable remediation — never a stack trace,
 * never a bare string. Every thrown error in the app funnels through the
 * error handler registered in app.ts (errorHandler in this module).
 */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly hint: string;

  constructor(status: number, code: string, hint: string) {
    super(`${code} (${status}): ${hint}`);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.hint = hint;
  }
}

export function httpError(status: number, code: string, hint: string): HttpError {
  return new HttpError(status, code, hint);
}

/**
 * Fastify error handler. Produces exactly {error, hint} for every failure:
 * - HttpError            → its own status/code/hint
 * - validation errors    → 400 bad_request with a short, actionable summary
 * - anything else ≥ 500  → 500 internal_error, detail logged only (never leaked)
 * - other known          → pass the status through with a generic remediation hint
 */
export function errorHandler(
  err: unknown,
  req: { log: { error: (obj: unknown, msg: string) => void } },
  reply: { code: (status: number) => { send: (body: unknown) => unknown } },
): void {
  if (err instanceof HttpError) {
    reply.code(err.status).send({ error: err.code, hint: err.hint });
    return;
  }
  const e = err as {
    statusCode?: number;
    validation?: { instancePath?: string; dataPath?: string; message?: string }[];
    message?: string;
  };

  if (e.validation && e.validation.length > 0) {
    const cap = e.validation.find(
      (v) =>
        /(members|names)$/.test((v.instancePath ?? v.dataPath ?? '').replace(/^\//, '')) &&
        /200|too big/i.test(v.message ?? ''),
    );
    if (cap) {
      reply.code(409).send({
        error: 'cap_reached',
        hint: 'a board can hold at most 200 member names; remove some names before saving',
      });
      return;
    }
    const summary = e.validation
      .map((v) => `${v.instancePath ?? v.dataPath ?? ''} ${v.message ?? 'is invalid'}`.trim())
      .slice(0, 5)
      .join('; ');
    reply.code(400).send({
      error: 'bad_request',
      hint: `request failed schema validation: ${summary}. Validate input against /openapi.json.`,
    });
    return;
  }

  const status = typeof e.statusCode === 'number' && e.statusCode >= 400 ? e.statusCode : 500;

  if (status >= 500) {
    req.log.error({ err }, 'unhandled server error');
    reply.code(500).send({
      error: 'internal_error',
      hint: 'unexpected server error; please retry later and report it if it persists',
    });
    return;
  }

  reply.code(status).send({
    error: typeof e.message === 'string' && e.message.length > 0 ? e.message : 'request_rejected',
    hint: 'request rejected; check your input against /openapi.json',
  });
}

/** Static 501 payload for scaffold stub routes (frozen contract shape). */
export const NOT_IMPLEMENTED = { error: 'not_implemented', hint: 'ships in v1' } as const;
