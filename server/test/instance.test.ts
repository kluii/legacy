import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { makeApp } from './helpers.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await makeApp();
});

afterAll(async () => {
  await app.close();
});

afterEach(() => {
  delete process.env.KLUI_INSTANCE_NAME;
});

describe('GET /instance', () => {
  it('echoes KLUI_INSTANCE_NAME without requiring a credential', async () => {
    process.env.KLUI_INSTANCE_NAME = 'Acme Klui';

    const res = await app.inject({ method: 'GET', url: '/api/v1/instance' });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ name: 'Acme Klui' });
  });

  it('defaults to Klui when KLUI_INSTANCE_NAME is absent', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/instance' });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ name: 'Klui' });
  });
});
