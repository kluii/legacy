/**
 * Link previews (round-2 pilot feedback: "og:image on Klui links with a custom
 * title for links that point at a board").
 *
 * Two things are easy to get wrong here and both are silent in a browser:
 *  1. the PNG must actually contain the board's name (a blank render still
 *     answers 200 with a plausible byte count);
 *  2. the document served at /b/<token> must carry the tags, because the
 *     unfurler never runs the SPA.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createBoard, makeApp, signup } from './helpers.js';
import { boardOgSvg, ogSafeText } from '../src/services/og.js';
import { describeBoard, injectMeta } from '../src/routes/og.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await makeApp();
});

afterAll(async () => {
  await app.close();
});

async function shareToken(boardId: string, cookie: string, mode: 'ro' | 'rw' = 'ro'): Promise<string> {
  const res = await app.inject({
    method: 'PUT',
    url: `/api/v1/boards/${boardId}/share`,
    headers: { cookie },
    payload: { mode },
  });
  return String(res.json<{ share_url: string }>().share_url).split('/b/')[1];
}

describe('og card rendering', () => {
  it("draws the board's real name, card count and column count into the SVG", () => {
    const short = boardOgSvg({ name: 'Sprint 3', cards: 18, columns: 4, archived: false });
    expect(short).toContain('Sprint 3');
    expect(short).toContain('18 cards');
    expect(short).toContain('4 columns');
    expect(short).toContain('width="1200" height="630"');
    // One <rect> per drawn card silhouette: 3 columns visible × 3 rows.
    expect((short.match(/<rect/g) ?? []).length).toBeGreaterThan(9);

    // A name too wide for one line wraps rather than shrinking to illegibility:
    // every word survives, in order, across the drawn lines.
    const long = boardOgSvg({ name: 'Refonte du site — Sprint 3', cards: 3, columns: 2, archived: false });
    const lines = long.match(/font-weight="600" font-size="\d+"[^>]*>([^<]*)</g) ?? [];
    const text = lines.map((line) => line.replace(/.*>/, '').replace(/<$/, '')).join(' ');
    expect(text).toContain('Refonte du site — Sprint 3');
  });

  it('escapes XML so a board named with markup cannot break the document', () => {
    const svg = boardOgSvg({ name: 'A < B & "C"', cards: 1, columns: 1, archived: false });
    expect(svg).not.toContain('< B');
    expect(svg).toContain('&lt; B');
    expect(svg).toContain('&amp;');
  });

  it('singularises one card and one column', () => {
    const svg = boardOgSvg({ name: 'Solo', cards: 1, columns: 1, archived: false });
    expect(svg).toContain('1 card ');
    expect(svg).toContain('1 column');
    expect(svg).not.toContain('1 cards');
    expect(svg).not.toContain('1 columns');
  });

  it('drops glyphs the bundled subset cannot render instead of shipping tofu', () => {
    expect(ogSafeText('Привет team')).toBe('team');
    expect(ogSafeText('Café — ça va')).toBe('Café — ça va');
    expect(ogSafeText('  spaced   out  ')).toBe('spaced out');
  });

  it('never draws the stats line into the footer, whatever the title wraps to', () => {
    // The bug this pins: a hard-coded title top put the stats baseline at y=559
    // on a three-line name while the footer sat at y=560, so two strings of
    // text were drawn on top of each other and the byte-count assertions still
    // passed. Every wrap length must keep a clear gap.
    const names = [
      'Solo',
      'Refonte du site — Sprint 3',
      'A very long board name that keeps going well past the width',
    ];
    for (const name of names) {
      const svg = boardOgSvg({ name, cards: 6, columns: 4, archived: false });
      const baselines = Array.from(
        svg.matchAll(
          /<text x="76" y="(\d+)"[^>]*font-family="Inter"(?: font-weight="600")?[^>]*font-size="(\d+)"/g,
        ),
        (m) => ({ y: Number(m[1]), size: Number(m[2]) }),
      );
      // The stats line is the 26px one, the footer the 24px one; relying on the
      // size instead of a y-window keeps a one-line title from being counted
      // as "two stats lines".
      const stats = baselines.filter((entry) => entry.size === 26);
      const footer = baselines.filter((entry) => entry.size === 24 && entry.y > 500);
      expect(stats.length, `${name}: stats line missing`).toBe(1);
      expect(footer.length, `${name}: footer missing`).toBe(1);
      expect(footer[0].y - stats[0].y, `${name}: stats and footer overlap`).toBeGreaterThanOrEqual(40);
    }
  });

  it('wraps a long title and truncates with an ellipsis rather than overflowing', () => {
    const long = 'A very long board name that keeps going well past the width of the drawn card area';
    const svg = boardOgSvg({ name: long, cards: 3, columns: 2, archived: false });
    expect(svg).toContain('…');
  });
});

describe('og meta injection', () => {
  it('replaces the shell title and appends og + twitter tags', () => {
    const html = '<html><head><title>Klui</title></head><body></body></html>';
    const out = injectMeta(html, {
      title: 'Sprint 3 — Klui',
      description: '18 cards · 4 columns',
      image: 'https://klui.example.com/og/b/sl_x.png',
      url: 'https://klui.example.com/b/sl_x',
    });
    expect(out).toContain('<title>Sprint 3 — Klui</title>');
    expect(out).not.toContain('<title>Klui</title>');
    expect(out).toContain('property="og:image"');
    expect(out).toContain('property="og:title" content="Sprint 3 — Klui"');
    expect(out).toContain('name="twitter:card" content="summary_large_image"');
    expect(out.indexOf('og:title')).toBeLessThan(out.indexOf('</head>'));
  });

  it('escapes quotes so a board name cannot break out of an attribute', () => {
    const out = injectMeta('<html><head><title>x</title></head></html>', {
      title: 'He said "hi" & left',
      description: 'd',
      image: null,
      url: 'https://x/b/1',
    });
    expect(out).toContain('&quot;hi&quot; &amp; left');
    expect(out).toContain('name="twitter:card" content="summary"');
    expect(out).not.toContain('property="og:image"');
  });

  it('describes a board without inventing numbers', () => {
    expect(describeBoard({ name: 'b', cards: 1, columns: 1, archived: false })).toBe(
      '1 card · 1 column · Open the link to add cards — no account needed.',
    );
    expect(describeBoard({ name: 'b', cards: 18, columns: 4, archived: true })).toBe(
      '18 cards · 4 columns · Read-only, archived.',
    );
  });
});

describe('board document meta', () => {
  it("serves the SPA shell with the board's own title and og:image", async () => {
    const { buildApp } = await import('../src/app.js');
    const { mkdtempSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const nodePath = await import('node:path');

    const dir = mkdtempSync(nodePath.join(tmpdir(), 'klui-og-'));
    writeFileSync(
      nodePath.join(dir, 'index.html'),
      '<!doctype html><html><head><title>Klui</title></head><body><div id="root"></div></body></html>',
    );
    const local = await buildApp({ enableSweeper: false, webDistDir: dir });
    try {
      const account = await signup(local);
      const board = await createBoard(local, account, { name: 'Sprint 3' });
      await local.inject({
        method: 'POST',
        url: `/api/v1/boards/${board.id}/cards`,
        headers: { cookie: account.cookie },
        payload: { column: 'To Do', title: 'one' },
      });
      const token = String(
        (
          await local.inject({
            method: 'PUT',
            url: `/api/v1/boards/${board.id}/share`,
            headers: { cookie: account.cookie },
            payload: { mode: 'ro' },
          })
        ).json<{ share_url: string }>().share_url,
      ).split('/b/')[1];

      const doc = await local.inject({ method: 'GET', url: `/b/${token}` });
      expect(doc.statusCode).toBe(200);
      expect(doc.headers['content-type']).toContain('text/html');
      expect(doc.body).toContain('<title>Sprint 3 — Klui</title>');
      expect(doc.body).toContain(`/og/b/${token}.png`);
      expect(doc.body).toContain('name="robots" content="noindex, nofollow"');
      expect(doc.body).toContain('id="root"');

      // An unknown token still boots the SPA but must not be previewable.
      const unknown = await local.inject({ method: 'GET', url: '/b/sl_nope' });
      expect(unknown.statusCode).toBe(200);
      expect(unknown.body).toContain('board link not found');
      expect(unknown.body).not.toContain('og:image');
    } finally {
      await local.close();
    }
  }, 30_000);
});

describe('og endpoints', () => {
  it('serves a real PNG for a live share token', async () => {
    const account = await signup(app);
    const board = await createBoard(app, account, { name: 'Preview board' });
    await app.inject({
      method: 'POST',
      url: `/api/v1/boards/${board.id}/cards`,
      headers: { cookie: account.cookie },
      payload: { column: 'To Do', title: 'one' },
    });
    const token = await shareToken(board.id, account.cookie);

    const png = await app.inject({ method: 'GET', url: `/og/b/${token}.png` });
    expect(png.statusCode).toBe(200);
    expect(png.headers['content-type']).toBe('image/png');
    // A PNG magic number, so a JSON error page can never pass as an image.
    expect(png.rawPayload.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(png.rawPayload.length).toBeGreaterThan(2000);

    const again = await app.inject({ method: 'GET', url: `/og/b/${token}.png` });
    expect(again.headers.etag).toBe(png.headers.etag);
  });

  it('answers 404 for an unknown token and never renders a random board', async () => {
    const res = await app.inject({ method: 'GET', url: '/og/b/sl_doesnotexist.png' });
    expect(res.statusCode).toBe(404);
  });

  it('serves a default product card', async () => {
    const res = await app.inject({ method: 'GET', url: '/og/default.png' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
  });
});
