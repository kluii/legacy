import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { hashSecret } from '../services/secrets.js';
import { baseUrl } from '../lib/base-url.js';
import { cachedOgCard, storeOgCard, type OgBoardFacts } from '../services/og.js';

/**
 * Link previews (round-2 pilot feedback): "og:image on Klui links, with custom
 * titles for links that point at a board".
 *
 * Link unfurlers fetch the URL with a bot user agent and never execute the SPA,
 * so the crawler sees an empty <div id="root"> unless the server answers the
 * document itself. These two routes are that answer:
 *
 *   GET /b/:token        → index.html with the board's own title, description
 *                          and og:image injected into <head>
 *   GET /og/b/:token.png → the 1200×630 card, drawn from the board's real state
 *
 * Everything here is public on purpose: the share token in the URL *is* the
 * credential, so whoever can open the link can already see these facts.
 */

const INDEX_CACHE_TTL_MS = 30_000;

interface IndexCache {
  html: string;
  readAt: number;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function instanceName(): string {
  return process.env.KLUI_INSTANCE_NAME?.trim() || 'Klui';
}

function readIndex(distDir: string, cache: { current: IndexCache | null }): string | null {
  const file = path.join(distDir, 'index.html');
  if (cache.current && Date.now() - cache.current.readAt < INDEX_CACHE_TTL_MS) return cache.current.html;
  try {
    const html = fs.readFileSync(file, 'utf8');
    cache.current = { html, readAt: Date.now() };
    return html;
  } catch {
    return null;
  }
}

interface MetaTags {
  title: string;
  description: string;
  image: string | null;
  url: string;
  type?: 'website' | 'article';
  noindex?: boolean;
}

/** Replace the document title and append og/twitter tags before </head>. */
export function injectMeta(html: string, meta: MetaTags): string {
  const tags = [
    `<meta property="og:type" content="${meta.type ?? 'website'}">`,
    `<meta property="og:site_name" content="${escapeHtml(instanceName())}">`,
    `<meta property="og:title" content="${escapeHtml(meta.title)}">`,
    `<meta property="og:description" content="${escapeHtml(meta.description)}">`,
    `<meta property="og:url" content="${escapeHtml(meta.url)}">`,
    `<meta name="twitter:card" content="${meta.image ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${escapeHtml(meta.title)}">`,
    `<meta name="twitter:description" content="${escapeHtml(meta.description)}">`,
    ...(meta.image
      ? [
          `<meta property="og:image" content="${escapeHtml(meta.image)}">`,
          `<meta property="og:image:width" content="1200">`,
          `<meta property="og:image:height" content="630">`,
          `<meta property="og:image:alt" content="${escapeHtml(meta.title)}">`,
          `<meta name="twitter:image" content="${escapeHtml(meta.image)}">`,
        ]
      : []),
    ...(meta.noindex ? [`<meta name="robots" content="noindex, nofollow">`] : []),
    `<meta name="description" content="${escapeHtml(meta.description)}">`,
  ].join('\n    ');

  // A page-specific <title> must win over the shell's generic one, so the
  // existing tag is replaced rather than joined by a second one.
  const withTitle = html.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(meta.title)}</title>`);
  return withTitle.replace('</head>', `    ${tags}\n  </head>`);
}

function truncate(value: string, max: number): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

function boardFacts(
  board: {
    name: string;
    archived_at: Date | null;
  },
  cards: number,
  columns: number,
): OgBoardFacts {
  return {
    name: truncate(board.name, 90),
    cards,
    columns,
    archived: board.archived_at !== null,
  };
}

export function describeBoard(facts: OgBoardFacts): string {
  const cards = `${facts.cards} card${facts.cards === 1 ? '' : 's'}`;
  const columns = `${facts.columns} column${facts.columns === 1 ? '' : 's'}`;
  const state = facts.archived ? 'Read-only, archived.' : 'Open the link to add cards — no account needed.';
  return `${cards} · ${columns} · ${state}`;
}

export function registerOgRoutes(app: FastifyInstance, distDir: string | null): void {
  const indexCache: { current: IndexCache | null } = { current: null };

  async function boardFor(token: string) {
    const board = await app.prisma.board.findUnique({ where: { share_token_hash: hashSecret(token) } });
    if (!board) return null;
    const [cards, columns] = await Promise.all([
      app.prisma.card.count({ where: { board_id: board.id } }),
      app.prisma.column.count({ where: { board_id: board.id } }),
    ]);
    return { board, facts: boardFacts(board, cards, columns) };
  }

  /**
   * The card itself. Unfurlers retry (Discord fetches once, Slack and Telegram
   * can ask several times), so the render is memoised per token for a few
   * minutes — rasterising 1200×630 on every hit is wasted work for an image
   * that only changes when the board does.
   */
  app.get<{ Params: { token: string } }>(
    '/og/b/:token.png',
    { schema: { hide: true } },
    async (req, reply) => {
      const { token } = req.params;
      const cached = cachedOgCard(token);
      if (cached) {
        const ifNoneMatch = req.headers['if-none-match'];
        if (ifNoneMatch === cached.etag) return reply.code(304).send();
        return reply
          .header('Content-Type', 'image/png')
          .header('Cache-Control', 'public, max-age=300')
          .header('ETag', cached.etag)
          .send(cached.png);
      }
      const found = await boardFor(token);
      if (!found) return reply.code(404).send({ error: 'not_found', hint: 'no board for this share link' });
      const entry = storeOgCard(token, found.facts);
      return reply
        .header('Content-Type', 'image/png')
        .header('Cache-Control', 'public, max-age=300')
        .header('ETag', entry.etag)
        .send(entry.png);
    },
  );

  /** The product card, for the landing page and anything else without a board. */
  app.get('/og/default.png', { schema: { hide: true } }, async (_req, reply) => {
    const key = '\u0000default';
    const cached = cachedOgCard(key);
    const facts: OgBoardFacts = {
      name: 'One link for people and agents.',
      cards: 0,
      columns: 3,
      archived: false,
    };
    const entry = cached ?? storeOgCard(key, facts);
    return reply
      .header('Content-Type', 'image/png')
      .header('Cache-Control', 'public, max-age=3600')
      .header('ETag', entry.etag)
      .send(entry.png);
  });

  /**
   * The board document. A browser gets the same SPA it always got — plus meta
   * tags it ignores; a crawler gets title and description without running React.
   */
  app.get<{ Params: { token: string } }>(
    '/b/:token',
    { schema: { hide: true } },
    async (req: FastifyRequest<{ Params: { token: string } }>, reply: FastifyReply) => {
      if (!distDir)
        return reply.code(404).send({ error: 'not_found', hint: 'web bundle not built on this instance' });
      const html = readIndex(distDir, indexCache);
      if (!html)
        return reply.code(404).send({ error: 'not_found', hint: 'web bundle not built on this instance' });

      const { token } = req.params;
      const found = await boardFor(token);
      const origin = baseUrl(req);
      if (!found) {
        // An unknown or rotated link still renders the SPA, which shows its own
        // not-found state — but it must never be indexed or previewed.
        return reply.type('text/html; charset=utf-8').send(
          injectMeta(html, {
            title: `${instanceName()} — board link not found`,
            description: 'This board link is unknown or was regenerated.',
            image: null,
            url: `${origin}/b/${token}`,
            noindex: true,
          }),
        );
      }

      const title = `${found.facts.name} — ${instanceName()}`;
      return reply
        .type('text/html; charset=utf-8')
        .header('Cache-Control', 'no-cache')
        .send(
          injectMeta(html, {
            title,
            description: describeBoard(found.facts),
            image: `${origin}/og/b/${token}.png`,
            url: `${origin}/b/${token}`,
            noindex: true, // a board link is a credential; keep it out of indexes
          }),
        );
    },
  );
}
