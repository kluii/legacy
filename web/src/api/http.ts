/**
 * HTTP transport for the Klui API: one fetch funnel, one error shape.
 * Errors are always {error, hint} — hint is a remediation, never a stack trace.
 */
import type { ErrorShape } from './types';

export const API_BASE = '/api/v1';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly hint: string;

  constructor(status: number, code: string, hint: string) {
    super(hint || code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.hint = hint;
  }
}

export type RequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  token?: string | null;
  signal?: AbortSignal;
  headers?: Record<string, string>;
};

/** The URL carries the bare share token; the API credential is `sl_<token>`. */
export function bearerToken(token: string): string {
  return token.startsWith('sl_') || token.startsWith('klui_') ? token : `sl_${token}`;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { ...options.headers };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers.Authorization = `Bearer ${bearerToken(options.token)}`;

  const response = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  });

  if (!response.ok) {
    let shape: ErrorShape = { error: 'internal_error', hint: `request failed (${response.status})` };
    try {
      const parsed = (await response.json()) as Partial<ErrorShape>;
      if (typeof parsed.error === 'string' && typeof parsed.hint === 'string') {
        shape = { error: parsed.error, hint: parsed.hint };
      }
    } catch {
      // non-JSON error body: keep the status fallback
    }
    throw new ApiError(response.status, shape.error, shape.hint);
  }

  if (response.status === 204) return undefined as T;
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Non-JSON response path (exports download as blobs). Same error shape. */
export async function requestBlob(path: string, token?: string | null): Promise<Blob> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${bearerToken(token)}`;
  const response = await fetch(`${API_BASE}${path}`, {
    headers,
    credentials: 'include',
  });
  if (!response.ok) {
    let shape: ErrorShape = { error: 'internal_error', hint: `export failed (${response.status})` };
    try {
      const parsed = (await response.json()) as Partial<ErrorShape>;
      if (typeof parsed.error === 'string' && typeof parsed.hint === 'string') {
        shape = { error: parsed.error, hint: parsed.hint };
      }
    } catch {
      // keep fallback
    }
    throw new ApiError(response.status, shape.error, shape.hint);
  }
  return response.blob();
}
