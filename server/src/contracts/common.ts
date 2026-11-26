/**
 * Shared zod building blocks for the FROZEN docs/03 API contract.
 * Scaffold owns these files (docs/superpowers/plans plan §S) — workers consume
 * named exports only; if a needed shape is missing, STOP and report, no local
 * re-declarations.
 *
 * Conventions (docs/03 "Agent-friendliness contract"):
 * - every route documents success + {error,hint} error shapes
 * - ids are UUID v4; cards/columns referenced by NAME or ID where docs/03 says so
 * - timestamps are ISO datetimes (absolute UTC for archive fields)
 */
import { z } from 'zod/v4';

export type Level = 'ro' | 'rw' | 'creator';

/** Who may reach a route:
 *  - public   — no credential (auth pages)
 *  - any      — any valid credential (session cookie or Bearer key), non-board-scoped
 *  - ro/rw/creator — minimum board level required (resolved server-side, docs/03)
 */
export type MinLevel = 'public' | 'any' | Level;

export const levelSchema = z.enum(['ro', 'rw', 'creator']);
export const shareModeSchema = z.enum(['ro', 'rw']);

/** The one error shape: {error, hint} — hint is a remediation, never a stack. */
export const errorSchema = z.object({
  error: z
    .string()
    .describe(
      'machine-readable error code: not_found | forbidden | invalid_credential | bad_request | conflict | cap_reached | invalid_assignee | rate_limited | not_implemented | internal_error | …',
    ),
  hint: z.string().describe('human/agent-readable remediation for this error (never a stack trace)'),
});

/** Scaffold stub payload — every contract route returns it until implemented. */
export const notImplementedSchema = z.object({
  error: z.literal('not_implemented'),
  hint: z.literal('ships in v1'),
});

export const uuidSchema = z.string().uuid().describe('UUID v4');

// ---------- entities ----------

export const columnSchema = z.object({
  id: uuidSchema.describe('column id'),
  // Unique per board so by-name addressing stays unambiguous (docs/01 §4.1).
  name: z.string().min(1).max(64).describe('column name; UNIQUE per board'),
  position: z.number().int().describe('rank; integer with 1024 gaps (docs/02 §3)'),
});

export const memberNameSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(64)
    .describe('member display name — the only valid assignee value (docs/01 §4.2)'),
  position: z.number().int().describe('order in the creator-managed assignee list'),
});

export const cardSchema = z.object({
  id: uuidSchema.describe('card id'),
  column_id: uuidSchema.describe('owning column id'),
  title: z.string().min(1).max(200).describe('required — the card must be readable without opening it'),
  description: z.string().max(5000).nullable().describe('plain multiline text; no rich markup v1'),
  assignee: z
    .string()
    .max(64)
    .nullable()
    .describe("member name; app-enforced against the board's member list"),
  tags: z.array(z.string()).describe('board-scoped tags, max 8, deduped, case kept as input'),
  due_at: z.string().datetime().nullable().describe('optional deadline, stored at UTC midnight; null = none'),
  done: z.boolean().describe('checked off by someone; the card stays in its column (round-2 pilot feedback)'),
  position: z.number().int().describe('rank within its column; 1024 gaps'),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime().describe('last-write-wins tiebreaker — return it so clients detect loss'),
});

export const tagSchema = z.object({
  name: z.string().min(1).max(32).describe('board-scoped tag name, case kept as input'),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .describe('chip color #rrggbb; hash-derived until the creator edits it'),
});

export const boardSummarySchema = z.object({
  id: uuidSchema,
  name: z.string(),
  role: levelSchema.describe("the caller's resolved level for this board"),
  archived: z.boolean().optional().describe('true when the board is ARCHIVED (read-only)'),
  archive_at: z
    .string()
    .datetime()
    .nullish()
    .describe('absolute UTC instant the board auto-archives; null = Never (round-3)'),
  member_count: z
    .number()
    .int()
    .nonnegative()
    .nullish()
    .describe("size of the board's member-name list (round-3)"),
  share_url: z
    .string()
    .nullish()
    .describe(
      'absolute /b/<token> link for the CURRENT share version — present for OWNED boards only (round-3)',
    ),
});

export const boardWithArchiveSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  archive_after_days: z.number().int().nullable().describe('10|20|30 preset, or null = Never'),
  archive_at: z
    .string()
    .datetime()
    .nullable()
    .describe('absolute UTC instant the board auto-archives; null = Never'),
  archived_at: z.string().datetime().nullable().describe('when archived; purge happens 30 days after this'),
  created_at: z.string().datetime(),
});

export const boardDetailSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  role: z.literal('creator'),
  share_url: z.string().describe("absolute share URL /b/<token> for the board's current share version"),
  archived: z.boolean(),
  archive_after_days: z.number().int().nullable(),
  archive_at: z.string().datetime().nullable(),
  created_at: z.string().datetime(),
  columns: z.array(columnSchema).describe('default seeds are To Do / In Progress / Done (docs/01 §3)'),
  member_names: z.array(memberNameSchema),
});

export const stateSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  level: levelSchema.describe("the caller's resolved level for this board (docs/03)"),
  archived: z.boolean(),
  archive_after_days: z.number().int().nullable(),
  archive_at: z.string().datetime().nullable(),
  archived_at: z.string().datetime().nullable(),
  columns: z.array(columnSchema),
  cards: z.array(cardSchema),
  member_names: z.array(memberNameSchema),
  tag_colors: z.array(tagSchema).describe('board tag palette, including hash-derived colors (round-1)'),
  share_url: z
    .string()
    .nullish()
    .describe('absolute /b/<token> link for the CURRENT share version — creator-only (round-3)'),
  share_mode: shareModeSchema
    .nullish()
    .describe('current share-link mode ro|rw — creator-only; matches what anonymous visitors get (round-3)'),
});

// ---------- archive scheduling (docs/01 §2, used by create/meta/restore) ----------

export const archiveAfterDaysSchema = z
  .number()
  .int()
  .refine((d) => d === 10 || d === 20 || d === 30, { message: 'preset must be 10, 20 or 30 days' })
  .nullish()
  .describe('archive-after preset in days (10 | 20 | 30); null/absent = Never');

export const archiveOnSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'custom date must be YYYY-MM-DD')
  .nullish()
  .describe('custom archive date YYYY-MM-DD; archives at exactly 23:59:59 UTC that day');

export const deletionConfirmationSchema = z.object({
  deleted: z.literal(true),
  id: uuidSchema.describe('id of the deleted entity'),
});

// ---------- route description / registry ----------

export type ContractRoute = {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Fastify-style path RELATIVE to /api/v1 (e.g. "/boards/:id/state"). */
  path: string;
  summary: string;
  /** OpenAPI tag: auth | me | boards | share | content | exports | realtime | mcp */
  tag: string;
  minLevel: MinLevel;
  params?: z.ZodTypeAny;
  querystring?: z.ZodTypeAny;
  body?: z.ZodTypeAny;
  okStatus: number;
  okSchema: z.ZodTypeAny;
  okDescription?: string;
  /** additional documented error statuses beyond the common set (e.g. 409, 422) */
  extraErrors?: Record<string, z.ZodTypeAny>;
  /** valid body sample (doc'd + exercised by the 501 stub-contract test) */
  sample?: Record<string, unknown>;
};

/**
 * Response schema map per route: success + common errors + extras + the 501 stub.
 * Common set derives from the route's minLevel so OpenAPI stays honest.
 */
export function contractResponses(r: ContractRoute): Record<string, z.ZodTypeAny> {
  const responses: Record<string, z.ZodTypeAny> = {
    '400': errorSchema,
    [String(r.okStatus)]: r.okSchema,
    '501': notImplementedSchema,
  };
  if (r.minLevel !== 'public') {
    responses['401'] = errorSchema;
    responses['429'] = errorSchema;
  }
  if (r.minLevel === 'ro' || r.minLevel === 'rw' || r.minLevel === 'creator') {
    responses['403'] = errorSchema;
    responses['404'] = errorSchema; // unknown/foreign board or entity
  } else if (r.minLevel === 'any') {
    responses['404'] = errorSchema;
  }
  if (r.extraErrors) {
    for (const [code, schema] of Object.entries(r.extraErrors)) {
      responses[code] = schema;
    }
  }
  return responses;
}
