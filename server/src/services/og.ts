import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

/**
 * Board preview card (round-2 pilot feedback: "og:image on Klui links, with a
 * custom title for links that point at a board").
 *
 * Link unfurlers never run the SPA, so both the meta tags and this PNG are
 * produced server-side. The card is drawn from the board's own state — its real
 * name, card count and columns — instead of a generic product banner: a preview
 * that says "Refonte du site — 18 cards · 4 columns" is what makes a pasted link
 * readable in Discord or Slack.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url)); // server/src/services (dev) or server/dist/services (built)
const FONT_DIR = path.resolve(HERE, '../../assets/fonts');
const FONT_REGULAR = path.join(FONT_DIR, 'Inter-Regular.otf');
const FONT_SEMIBOLD = path.join(FONT_DIR, 'Inter-SemiBold.otf');
const FONT_FILES = [FONT_REGULAR, FONT_SEMIBOLD].filter((file) => fs.existsSync(file));

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

export interface OgBoardFacts {
  name: string;
  cards: number;
  columns: number;
  archived: boolean;
}

const COLORS = {
  canvas: '#0a0a0a',
  surface: '#141414',
  surface2: '#1e1e1e',
  line: '#313131',
  grid: '#191919',
  ink: '#ffffff',
  ash: '#a7a7a7',
  mist: '#828282',
};

/**
 * The bundled font is subset to Latin-1 + common punctuation. Anything outside
 * it would render as tofu boxes, so unsupported code points are dropped rather
 * than shipped as broken glyphs (a Cyrillic or emoji board name loses those
 * characters in the preview; the page itself still shows the real title).
 */
export function ogSafeText(value: string): string {
  return value
    .replace(
      /[^\u0020-\u007E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC\u2192\u00B7]/g,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Greedy wrap with an approximate advance width (resvg exposes no metrics API).
 * Inter's average advance is ~0.52em for regular weight and ~0.55em semibold;
 * the estimates are deliberately conservative so a long title wraps early
 * instead of running off the canvas.
 */
function wrapTitle(title: string, fontSize: number, maxWidth: number, maxLines: number): string[] {
  const perChar = fontSize * 0.56;
  const maxChars = Math.max(6, Math.floor(maxWidth / perChar));
  const words = title.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
      continue;
    }
    if (current) lines.push(current);
    current = word;
    if (lines.length === maxLines) break;
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === 0) lines.push('');
  // Signal truncation the same way the UI does, rather than cutting mid-word.
  if (lines.length === maxLines) {
    const joined = lines.join(' ');
    if (joined.length < title.length) {
      const last = lines[maxLines - 1] ?? '';
      lines[maxLines - 1] = `${last.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
    }
  }
  return lines;
}

function columnGlyphs(count: number): string {
  const visible = Math.max(1, Math.min(3, count));
  const tones = [COLORS.surface, COLORS.surface, COLORS.surface];
  const parts: string[] = [];
  let x = 700;
  for (let index = 0; index < visible; index += 1) {
    const height = 300;
    const width = 145;
    parts.push(`<rect x="${x}" y="190" width="${width}" height="${height}" rx="10" fill="${tones[index]}"/>`);
    // Three card silhouettes per column; the rows are what make the shape read
    // as a kanban board rather than three grey rectangles.
    for (let row = 0; row < 3; row += 1) {
      const cardY = 206 + row * 92;
      const cardW = width - 24;
      parts.push(
        `<rect x="${x + 12}" y="${cardY}" width="${cardW}" height="72" rx="7" fill="${COLORS.surface2}"/>`,
      );
      parts.push(
        `<rect x="${x + 24}" y="${cardY + 14}" width="${cardW - 40}" height="7" rx="3.5" fill="${COLORS.ash}"/>`,
      );
      parts.push(
        `<rect x="${x + 24}" y="${cardY + 30}" width="${Math.max(24, cardW - 70)}" height="6" rx="3" fill="${COLORS.line}"/>`,
      );
      parts.push(
        `<rect x="${x + 24}" y="${cardY + 44}" width="${Math.max(16, cardW - 110)}" height="6" rx="3" fill="${COLORS.line}"/>`,
      );
    }
    x += width + 20;
  }
  return parts.join('');
}

/** The 1200×630 SVG for one board; exported so tests can assert the real content. */
export function boardOgSvg(facts: OgBoardFacts): string {
  const title = ogSafeText(facts.name) || 'Untitled board';
  // Long names step down a size instead of wrapping into an unreadable block.
  const fontSize = title.length > 46 ? 50 : title.length > 28 ? 58 : 66;
  const lines = wrapTitle(title, fontSize, 560, 3);
  const lineHeight = Math.round(fontSize * 1.14);
  // The title block is BOTTOM-anchored: whatever the wrap produces (1 to 3
  // lines), the last line lands on a fixed baseline, so the stats line below it
  // can never drift into the footer. Hard-coding a top offset put the stats at
  // y=559 on a three-line title and the footer at y=560 — two strings of text
  // drawn on top of each other, which still looked "fine" in a byte count test.
  const TITLE_BASELINE = 400;
  const titleTop = TITLE_BASELINE - (lines.length - 1) * lineHeight;
  const titleSvg = lines
    .map(
      (line, index) =>
        `<text x="76" y="${titleTop + index * lineHeight}" fill="${COLORS.ink}" font-family="Inter" font-weight="600" font-size="${fontSize}" letter-spacing="-1.2">${escapeXml(line)}</text>`,
    )
    .join('');

  const stats = [
    `${facts.cards} card${facts.cards === 1 ? '' : 's'}`,
    `${facts.columns} column${facts.columns === 1 ? '' : 's'}`,
    facts.archived ? 'archived' : 'one link',
  ].join('   ·   ');

  const gridLines: string[] = [];
  for (let x = 0; x <= OG_WIDTH; x += 60)
    gridLines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${OG_HEIGHT}"/>`);
  for (let y = 0; y <= OG_HEIGHT; y += 60)
    gridLines.push(`<line x1="0" y1="${y}" x2="${OG_WIDTH}" y2="${y}"/>`);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}">
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="${COLORS.canvas}"/>
  <g stroke="${COLORS.grid}" stroke-width="1">${gridLines.join('')}</g>
  <text x="76" y="112" fill="${COLORS.ink}" font-family="Inter" font-weight="600" font-size="30" letter-spacing="-0.6">Klui</text>
  <text x="152" y="112" fill="${COLORS.mist}" font-family="Inter" font-size="24">shared kanban</text>
  ${titleSvg}
  <text x="76" y="${TITLE_BASELINE + 58}" fill="${COLORS.ash}" font-family="Inter" font-size="26">${escapeXml(stats)}</text>
  ${columnGlyphs(facts.columns)}
  <line x1="76" y1="512" x2="1124" y2="512" stroke="${COLORS.line}" stroke-width="1"/>
  <text x="76" y="560" fill="${COLORS.ash}" font-family="Inter" font-size="24">Open the link, add a card. No account needed.</text>
</svg>`;
}

export function renderPng(svg: string): Buffer {
  const renderer = new Resvg(svg, {
    fitTo: { mode: 'width', value: OG_WIDTH },
    font: {
      fontFiles: FONT_FILES,
      loadSystemFonts: false,
      defaultFontFamily: 'Inter',
    },
  });
  return Buffer.from(renderer.render().asPng());
}

/** Cache entry per board token; link unfurlers retry, so a cached body avoids re-rasterising. */
interface CachedCard {
  png: Buffer;
  etag: string;
  expires: number;
}

const CACHE_TTL_MS = 5 * 60_000;
const CACHE_MAX = 120;
const cache = new Map<string, CachedCard>();

export function cachedOgCard(key: string): CachedCard | undefined {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (entry.expires < Date.now()) {
    cache.delete(key);
    return undefined;
  }
  return entry;
}

export function storeOgCard(key: string, facts: OgBoardFacts): CachedCard {
  const png = renderPng(boardOgSvg(facts));
  const etag = `"${facts.cards}-${facts.columns}-${facts.archived ? 1 : 0}-${facts.name.length}-${png.length}"`;
  const entry: CachedCard = { png, etag, expires: Date.now() + CACHE_TTL_MS };
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, entry);
  return entry;
}
