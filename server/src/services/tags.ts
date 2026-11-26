import { Prisma, type Board, type PrismaClient } from '@prisma/client';
import { httpError } from '../lib/errors.js';

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/** FNV-1a 32-bit — same rule as the original web chip color (hue mod 360). */
export function tagHue(tag: string): number {
  let hash = 2166136261;
  for (let i = 0; i < tag.length; i++) {
    hash ^= tag.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 360;
}

function hueToRgb(p: number, q: number, t: number): number {
  let channel = t;
  if (channel < 0) channel += 1;
  if (channel > 1) channel -= 1;
  if (channel < 1 / 6) return p + (q - p) * 6 * channel;
  if (channel < 1 / 2) return q;
  if (channel < 2 / 3) return p + (q - p) * (2 / 3 - channel) * 6;
  return p;
}

function toHex(value: number): string {
  return Math.round(value * 255)
    .toString(16)
    .padStart(2, '0');
}

/** hsl(tagHue, 75%, 55%) → #rrggbb (the hash-derived default chip color). */
export function defaultTagColor(tag: string): string {
  const h = tagHue(tag) / 360;
  const s = 0.75;
  const l = 0.55;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return `#${toHex(hueToRgb(p, q, h + 1 / 3))}${toHex(hueToRgb(p, q, h))}${toHex(hueToRgb(p, q, h - 1 / 3))}`;
}

/** Palette stored on boards.tag_colors; malformed entries fall back to derived colors. */
export function readPalette(value: Prisma.JsonValue): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const palette: Record<string, string> = {};
  for (const [name, color] of Object.entries(value)) {
    if (typeof color === 'string' && HEX_COLOR.test(color)) palette[name] = color;
  }
  return palette;
}

export function dueDate(value: string | null | undefined): Date | null | undefined {
  if (value === undefined || value === null) return value;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw httpError(400, 'bad_request', 'due_at must be a real calendar date in YYYY-MM-DD form');
  }
  return parsed;
}

export async function boardTagPalette(
  prisma: PrismaClient,
  boardId: string,
): Promise<{ name: string; color: string }[]> {
  const [board, cards] = await Promise.all([
    prisma.board.findUnique({ where: { id: boardId }, select: { tag_colors: true } }),
    prisma.card.findMany({ where: { board_id: boardId }, select: { tags: true } }),
  ]);
  const palette = readPalette(board?.tag_colors ?? {});
  const names = new Set<string>(Object.keys(palette));
  for (const card of cards) for (const tag of card.tags) names.add(tag);
  return [...names]
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({ name, color: palette[name] ?? defaultTagColor(name) }));
}

export async function upsertTagPalette(
  prisma: PrismaClient,
  board: Board,
  input: Record<string, string>,
): Promise<{ name: string; color: string }[]> {
  const palette = readPalette(board.tag_colors);
  for (const [rawName, color] of Object.entries(input)) {
    const name = rawName.trim();
    if (name.length === 0) continue;
    if (color.length === 0) continue;
    palette[name] = color;
  }
  await prisma.board.update({
    where: { id: board.id },
    data: { tag_colors: palette as Prisma.InputJsonValue },
  });
  return boardTagPalette(prisma, board.id);
}
