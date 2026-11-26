/**
 * Contract-stub acceptance: EVERY registry route answers exactly
 * 501 {error:"not_implemented", hint:"ships in v1"} (with a valid sample body
 * when the route takes one), and the OpenAPI artifacts (/docs UI +
 * /openapi.json + /api/v1/openapi.json) are live.
 */
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { ContractRoute } from '../src/contracts/common.js';
import { ROUTES } from '../src/contracts/routes.js';
import { IMPLEMENTED_ROUTES, routeKey } from '../src/routes/implemented.js';
import { NOT_IMPLEMENTED } from '../src/lib/errors.js';

const app = await buildApp({ enableSweeper: false });

const STUB_ID = '7d1a3aa0-f7ce-4a56-9f3d-9d8cb6b83bf5';

function urlFor(route: ContractRoute): string {
  return `/api/v1${route.path}`
    .split('/')
    .map((seg) => (seg.startsWith(':') ? STUB_ID : seg))
    .join('/');
}

describe('501 contract stubs', () => {
  it('registry holds one entry per docs/03 endpoint', () => {
    // docs/03 "Endpoints": 5 auth + 3 me/key + 7 boards + 5 share + 12 content
    // + 2 exports + 1 events + 1 PATCH /me email + 1 public GET /instance
    // + 2 tag palette + 2 admin (user list + password reset, round-3)
    // + 3 board keys (round-4: creator-issued klub_ agent credentials)
    // + 3 card comments (list/create/delete) + 3 imports (Klui restore,
    // Trello preview, Trello confirm — round-5).
    // + 3 outbound-webhook routes (wave 2: PUT/GET/DELETE /boards/:id/webhook).
    // + 3 daily-digest routes (wave 3: GET/PATCH /me/digest, POST /me/digest/test).
    // + 2 self-service password reset (Phase 4: /auth/password-reset/request + confirm).
    expect(ROUTES.length).toBe(55);
  });

  for (const route of ROUTES) {
    if (IMPLEMENTED_ROUTES.has(routeKey(route.method, route.path))) continue;
    it(`${route.method} ${route.path} → 501 exactly {error:"not_implemented", hint:"ships in v1"}`, async () => {
      const res = await app.inject({
        method: route.method,
        url: urlFor(route),
        ...(route.sample ? { payload: route.sample } : {}),
      });
      expect(res.statusCode).toBe(501);
      const body = res.json<Record<string, unknown>>();
      expect(body).toEqual({ ...NOT_IMPLEMENTED });
      expect(Object.keys(body).sort()).toEqual(['error', 'hint']);
    });
  }
});

describe('OpenAPI artifacts', () => {
  it('GET /docs serves the Swagger UI', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
  });

  it('GET /openapi.json serves the generated OpenAPI document', async () => {
    const res = await app.inject({ method: 'GET', url: '/openapi.json' });
    expect(res.statusCode).toBe(200);
    const doc = res.json<{ info: { title: string }; paths: Record<string, unknown> }>();
    expect(doc.info.title).toBe('Klui API');
    expect(Object.keys(doc.paths)).toContain('/api/v1/boards');
    expect(Object.keys(doc.paths)).toContain('/api/v1/boards/{id}/state');
    expect(Object.keys(doc.paths)).toContain('/api/v1/cards/{card_id}');
    expect(Object.keys(doc.paths['/api/v1/cards/{card_id}/comments'] as Record<string, unknown>)).toEqual(
      expect.arrayContaining(['get', 'post']),
    );
    expect(Object.keys(doc.paths['/api/v1/comments/{comment_id}'] as Record<string, unknown>)).toContain(
      'delete',
    );
  });

  it('GET /api/v1/openapi.json serves the same document (docs/03 agent-friendliness #1)', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/openapi.json' });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ info: { title: string } }>().info.title).toBe('Klui API');
  });
});
