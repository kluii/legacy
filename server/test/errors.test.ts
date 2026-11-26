import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { httpError } from '../src/lib/errors.js';

const app = await buildApp({ enableSweeper: false });

app.get('/test-boom', async () => {
  throw httpError(403, 'forbidden', 'ask the creator for write access');
});

app.get('/test-kaboom', async () => {
  throw new Error('secret internal detail must never leak');
});

describe('error shape', () => {
  it('HttpError exits as exactly {error, hint}', async () => {
    const res = await app.inject({ method: 'GET', url: '/test-boom' });
    expect(res.statusCode).toBe(403);
    const body = res.json<{ error: string; hint: string }>();
    expect(body).toEqual({ error: 'forbidden', hint: 'ask the creator for write access' });
    expect(Object.keys(body).sort()).toEqual(['error', 'hint']);
    expect(body.hint).not.toMatch(/stack|Error:/i);
  });

  it("unknown errors exit as {error:'internal_error', hint} — no stack, no detail", async () => {
    const res = await app.inject({ method: 'GET', url: '/test-kaboom' });
    expect(res.statusCode).toBe(500);
    const body = res.json<{ error: string; hint: string }>();
    expect(body.error).toBe('internal_error');
    expect(typeof body.hint).toBe('string');
    expect(body.hint.length).toBeGreaterThan(0);
    expect(Object.keys(body).sort()).toEqual(['error', 'hint']);
    expect(JSON.stringify(body)).not.toContain('secret internal detail');
    expect(JSON.stringify(body)).not.toContain('stack');
  });

  it("unknown routes exit as {error:'not_found', hint} — the API map hint included", async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/definitely/not/a/route' });
    expect(res.statusCode).toBe(404);
    const body = res.json<{ error: string; hint: string }>();
    expect(Object.keys(body).sort()).toEqual(['error', 'hint']);
    expect(body.error).toBe('not_found');
    expect(body.hint).toContain('/openapi.json');
  });

  it("invalid request bodies exit as {error:'bad_request', hint} with a remediation", async () => {
    // POST /boards requires name + members; send an empty object.
    const res = await app.inject({ method: 'POST', url: '/api/v1/boards', payload: {} });
    expect(res.statusCode).toBe(400);
    const body = res.json<{ error: string; hint: string }>();
    expect(Object.keys(body).sort()).toEqual(['error', 'hint']);
    expect(body.error).toBe('bad_request');
    expect(body.hint.toLowerCase()).toContain('validation');
  });
});
