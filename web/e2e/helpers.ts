import { expect, type APIRequestContext } from '@playwright/test';

export const BASE_URL = process.env.KLUI_E2E_BASE_URL ?? 'http://localhost:8080';
export const E2E_PASSWORD = process.env.KLUI_E2E_PASSWORD ?? 'klui-e2e-password';
export const ADMIN_USERNAME = process.env.KLUI_E2E_ADMIN_USERNAME ?? 'e2e-admin';
export const ADMIN_PASSWORD = process.env.KLUI_E2E_ADMIN_PASSWORD ?? E2E_PASSWORD;

export type Credentials = { username: string; password: string };
export type Board = {
  id: string;
  name: string;
  share_url: string;
  columns: Array<{ id: string; name: string; position: number }>;
};
export type Card = { id: string; title: string; column_id: string };

export const apiUrl = (path: string) => `${BASE_URL}${path}`;

export function uniqueName(prefix: string): string {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}-${suffix}`.slice(0, 32);
}

async function signup(request: APIRequestContext, username: string): Promise<Credentials> {
  const response = await request.post(apiUrl('/api/v1/auth/signup'), {
    data: { username, email: `${username}@example.test`, password: E2E_PASSWORD },
  });
  const body = await response.text();
  expect(response.status(), body).toBe(201);
  return { username, password: E2E_PASSWORD };
}

export async function createAccount(request: APIRequestContext, prefix = 'e2e'): Promise<Credentials> {
  return signup(request, uniqueName(prefix));
}

/** Admin account comes from env when present, otherwise the first API signup creates it. */
export async function ensureAdminAccount(request: APIRequestContext): Promise<Credentials> {
  const login = await request.post(apiUrl('/api/v1/auth/login'), {
    data: { username: ADMIN_USERNAME, password: ADMIN_PASSWORD },
  });
  if (login.ok()) return { username: ADMIN_USERNAME, password: ADMIN_PASSWORD };
  return signup(request, ADMIN_USERNAME);
}

export async function createBoard(
  request: APIRequestContext,
  name = uniqueName('board'),
  members = ['alice', 'bob'],
): Promise<Board> {
  const response = await request.post(apiUrl('/api/v1/boards'), {
    data: { name, members, archive_after_days: 10 },
  });
  const body = await response.text();
  expect(response.status(), body).toBe(201);
  return JSON.parse(body) as Board;
}

export async function createCard(
  request: APIRequestContext,
  boardId: string,
  columnId: string,
  title = uniqueName('card'),
): Promise<Card> {
  const response = await request.post(apiUrl(`/api/v1/boards/${boardId}/cards`), {
    data: { title, column: columnId },
  });
  const body = await response.text();
  expect(response.status(), body).toBe(201);
  return JSON.parse(body) as Card;
}

export function sharePath(shareUrl: string): string {
  return new URL(shareUrl, BASE_URL).pathname;
}
