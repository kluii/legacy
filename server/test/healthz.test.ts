import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';

const app = await buildApp({ enableSweeper: false });
await app.ready();

// Prisma client pointed at a closed port — health must degrade, never throw.
const deadPrisma = new PrismaClient({ datasourceUrl: 'postgresql://klui:wrong@127.0.0.1:59999/klui' });
const deadApp = await buildApp({ prisma: deadPrisma, enableSweeper: false });
await deadApp.ready();

afterAll(async () => {
  await deadPrisma.$connect().catch(() => undefined); // settle before disconnect
  await app.close();
  await deadApp.close();
  await deadPrisma.$disconnect();
});

describe('/healthz', () => {
  it("reports 200 {version, db:'up'} against the real dev Postgres", async () => {
    const res = await app.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ version: string; db: string }>();
    expect(body.db).toBe('up');
    expect(typeof body.version).toBe('string');
    expect(body.version.length).toBeGreaterThan(0);
  });

  it("reports 503 {version, db:'down'} when the database is unreachable (fails CLOSED for probes)", async () => {
    await deadPrisma.$connect().catch(() => undefined); // expected refusal — settle, don't crash
    const res = await deadApp.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(503);
    const body = res.json<{ version: string; db: string }>();
    expect(body.db).toBe('down');
    expect(typeof body.version).toBe('string');
  });
});
