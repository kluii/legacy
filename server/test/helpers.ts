import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';

export async function makeApp(): Promise<FastifyInstance> {
  const app = await buildApp({ enableSweeper: false });
  await app.ready();
  return app;
}

let seq = 0;
export function unique(prefix = 'u'): string {
  seq += 1;
  return `${prefix}${Date.now().toString(36).slice(-5)}${seq.toString(36)}${randomUUID().slice(0, 4)}`;
}

export function cookiesFrom(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  return list
    .map((c) => String(c).split(';')[0])
    .filter((c) => {
      const [, value = ''] = c.split('=');
      return value.length > 0;
    })
    .join('; ');
}

export interface Account {
  id: string;
  username: string;
  email: string;
  password: string;
  cookie: string;
  is_instance_admin: boolean;
}

export async function signup(
  app: FastifyInstance,
  overrides: Partial<{ username: string; email: string; password: string }> = {},
): Promise<Account> {
  const username = overrides.username ?? unique('user');
  const email = overrides.email ?? `${username}@example.com`;
  const password = overrides.password ?? 'correct horse battery';
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/signup',
    payload: { username, email, password },
  });
  if (res.statusCode !== 201) throw new Error(`signup failed ${res.statusCode}: ${res.body}`);
  const body = res.json<{ id: string; username: string; email: string; is_instance_admin: boolean }>();
  return {
    id: body.id,
    username: body.username,
    email: body.email,
    password,
    cookie: cookiesFrom(res),
    is_instance_admin: body.is_instance_admin,
  };
}

export async function createBoard(
  app: FastifyInstance,
  account: Account,
  payload: Record<string, unknown> = {},
): Promise<{ id: string; body: Record<string, unknown> }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/boards',
    headers: { cookie: account.cookie },
    payload: { name: `Board ${unique('b')}`, members: ['alice', 'bob'], ...payload },
  });
  if (res.statusCode !== 201) throw new Error(`create board failed ${res.statusCode}: ${res.body}`);
  const body = res.json<{ id: string } & Record<string, unknown>>();
  return { id: body.id, body };
}
