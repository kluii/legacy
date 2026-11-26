import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import type { BoardWebhook, PrismaClient } from '@prisma/client';
import { httpError } from '../lib/errors.js';
import type { SseEvent } from '../realtime/bus.js';

const CACHE_TTL_MS = 30_000;
const DELIVERY_TIMEOUT_MS = 5_000;
const CACHE_MAX = 10_000;
const cache = new Map<string, { expires: number; row: BoardWebhook | null }>();
const versions = new Map<string, number>();

export function invalidateWebhookCache(boardId: string): void {
  versions.set(boardId, (versions.get(boardId) ?? 0) + 1);
  cache.delete(boardId);
  if (versions.size > CACHE_MAX) {
    for (const key of versions.keys()) if (!cache.has(key)) versions.delete(key);
  }
}

function remember(boardId: string, row: BoardWebhook | null): void {
  const now = Date.now();
  if (cache.size >= CACHE_MAX) {
    for (const [key, entry] of cache) if (entry.expires <= now) cache.delete(key);
  }
  cache.set(boardId, { expires: now + CACHE_TTL_MS, row });
}

async function lookupWebhook(prisma: PrismaClient, boardId: string): Promise<BoardWebhook | null> {
  const hit = cache.get(boardId);
  if (hit && hit.expires > Date.now()) return hit.row;
  const seen = versions.get(boardId) ?? 0;
  const row = await prisma.boardWebhook.findUnique({ where: { board_id: boardId } });
  // A PUT/DELETE that landed while this read was in flight wins: never cache or
  // deliver the pre-invalidation row (DELETE stops deliveries immediately).
  if ((versions.get(boardId) ?? 0) !== seen) {
    const fresh = await prisma.boardWebhook.findUnique({ where: { board_id: boardId } });
    remember(boardId, fresh);
    return fresh;
  }
  remember(boardId, row);
  return row;
}

function ipv4IsPrivate(host: string): boolean {
  const parts = host.split('.').map((part) => Number.parseInt(part, 10));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255))
    return false;
  const [a, b, c] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

function ipv6Bytes(host: string): number[] | null {
  let hex = host.split('%')[0];
  if (hex.includes('.')) {
    const cut = hex.lastIndexOf(':');
    if (cut < 0) return null;
    const v4 = hex
      .slice(cut + 1)
      .split('.')
      .map((part) => Number.parseInt(part, 10));
    if (v4.length !== 4 || v4.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
    hex = `${hex.slice(0, cut + 1)}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`;
  }
  const halves = hex.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (missing < 0) return null;
  const groups = halves.length === 2 ? [...head, ...Array(missing).fill('0'), ...tail] : head;
  if (groups.length !== 8) return null;
  const bytes: number[] = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(group)) return null;
    const value = Number.parseInt(group, 16);
    bytes.push((value >> 8) & 255, value & 255);
  }
  return bytes;
}

function ipv6IsPrivate(bytes: number[]): boolean {
  if (bytes.every((byte) => byte === 0)) return true;
  if (bytes.slice(0, 15).every((byte) => byte === 0) && bytes[15] === 1) return true;
  if (bytes.slice(0, 10).every((byte) => byte === 0) && bytes[10] === 0xff && bytes[11] === 0xff) {
    return ipv4IsPrivate(bytes.slice(12).join('.'));
  }
  if (bytes.slice(0, 12).every((byte) => byte === 0)) return ipv4IsPrivate(bytes.slice(12).join('.'));
  if (bytes[0] === 0xfe && (bytes[1] & 0xc0) !== 0) return true;
  return (bytes[0] & 0xfe) === 0xfc;
}

/** Literal localhost/private-range check (no DNS lookup). Tests opt out with KLUI_WEBHOOK_ALLOW_PRIVATE=1. */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  const family = isIP(host);
  if (family === 4) return ipv4IsPrivate(host);
  if (family === 6) {
    const bytes = ipv6Bytes(host);
    return bytes === null ? true : ipv6IsPrivate(bytes);
  }
  return false;
}

function badUrl(): never {
  throw httpError(400, 'bad_request', 'webhook URL must be a public https:// endpoint');
}

/** Store URLs only when they are public https endpoints (private allowed in tests). */
export function validateWebhookUrl(input: string): string {
  const allowPrivate = process.env.KLUI_WEBHOOK_ALLOW_PRIVATE === '1';
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    badUrl();
  }
  if (!allowPrivate && (url.protocol !== 'https:' || isPrivateHost(url.hostname))) badUrl();
  if (allowPrivate && url.protocol !== 'https:' && url.protocol !== 'http:') badUrl();
  return input;
}

async function postOnce(url: string, body: string, eventId: string, boardId: string): Promise<number> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Klui-Event-Id': eventId,
        'X-Klui-Board': boardId,
      },
      body,
      redirect: 'manual',
      signal: controller.signal,
    });
    return response.status;
  } catch {
    return 0;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Best-effort outbound delivery: never throws into the mutating request.
 * One retry on network error or 5xx; the final status is recorded on the row.
 */
export async function deliverWebhook(prisma: PrismaClient, boardId: string, event: SseEvent): Promise<void> {
  try {
    if (event.type === 'snapshot.required') return;
    const webhook = await lookupWebhook(prisma, boardId);
    if (!webhook) return;

    const eventId = event.id !== undefined ? String(event.id) : randomUUID();
    const body = JSON.stringify({
      board_id: boardId,
      event: { type: event.type, payload: event.payload },
      idempotency_key: eventId,
    });

    let status = await postOnce(webhook.url, body, eventId, boardId);
    if (status === 0 || status >= 500) status = await postOnce(webhook.url, body, eventId, boardId);

    await prisma.boardWebhook.updateMany({
      where: { board_id: boardId },
      data: { last_delivery_at: new Date(), last_status: status },
    });
  } catch {
    // Outbound delivery is a side channel: a failure never affects the board write.
  }
}

export function webhookView(row: BoardWebhook) {
  return {
    url: row.url,
    created_at: row.created_at.toISOString(),
    last_delivery_at: row.last_delivery_at ? row.last_delivery_at.toISOString() : null,
    last_status: row.last_status,
  };
}
