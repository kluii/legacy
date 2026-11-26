/** Digest delivery: webhook POST and/or SMTP email per user, driven by the hourly sweeper. */
import { randomUUID } from 'node:crypto';
import nodemailer from 'nodemailer';
import type { PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import { digestIsEmpty } from './build.js';
import { collectDigest } from './collect.js';
import { digestHtml, digestText } from './format.js';
import type { Digest } from './types.js';

export type DigestChannel = 'webhook' | 'email';

export interface DigestError {
  channel: DigestChannel;
  message: string;
}

export interface DeliveryResult {
  delivered: DigestChannel[];
  errors: DigestError[];
}

export interface DigestLogger {
  info: (obj: Record<string, unknown>, msg: string) => void;
  warn: (obj: Record<string, unknown>, msg: string) => void;
  error: (obj: Record<string, unknown>, msg: string) => void;
}

export interface DeliveryInput {
  digest: Digest;
  user_id: string;
  webhook_url: string | null;
  email: string | null;
  log?: DigestLogger;
}

/** Fail-closed: email exists only when every SMTP env var is set. */
export function smtpConfigured(): boolean {
  return ['KLUI_SMTP_HOST', 'KLUI_SMTP_PORT', 'KLUI_SMTP_USER', 'KLUI_SMTP_PASS', 'KLUI_SMTP_FROM'].every(
    (name) => (process.env[name] ?? '').trim().length > 0,
  );
}

const DELIVERY_TIMEOUT_MS = 5_000;

async function postOnce(url: string, body: string, eventId: string): Promise<number> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Klui-Event-Id': eventId },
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

async function deliverWebhook(input: DeliveryInput): Promise<DigestError | null> {
  if (!input.webhook_url) return null;
  const eventId = randomUUID();
  const body = JSON.stringify({
    type: 'digest.daily',
    user_id: input.user_id,
    date: input.digest.date,
    digest: input.digest,
  });
  let status = await postOnce(input.webhook_url, body, eventId);
  if (status === 0 || status >= 500) status = await postOnce(input.webhook_url, body, eventId);
  if (status >= 200 && status < 300) {
    input.log?.info({ user_id: input.user_id, status }, 'digest: webhook delivered');
    return null;
  }
  input.log?.warn({ user_id: input.user_id, status }, 'digest: webhook delivery failed');
  return { channel: 'webhook', message: status === 0 ? 'network error' : `webhook answered ${status}` };
}

async function deliverEmail(input: DeliveryInput): Promise<DigestError | null> {
  if (!smtpConfigured()) return null;
  if (!input.email) {
    input.log?.warn({ user_id: input.user_id }, 'digest: email skipped — account has no email');
    return { channel: 'email', message: 'account has no email' };
  }
  const port = Number.parseInt(process.env.KLUI_SMTP_PORT ?? '', 10);
  const transport = nodemailer.createTransport({
    host: process.env.KLUI_SMTP_HOST,
    port: Number.isFinite(port) ? port : 587,
    secure: port === 465,
    auth: { user: process.env.KLUI_SMTP_USER, pass: process.env.KLUI_SMTP_PASS },
  });
  try {
    await transport.sendMail({
      from: process.env.KLUI_SMTP_FROM,
      to: input.email,
      subject: `Klui — daily digest (${input.digest.boards.length} boards)`,
      text: digestText(input.digest),
      html: digestHtml(input.digest),
    });
    input.log?.info({ user_id: input.user_id }, 'digest: email delivered');
    return null;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'email delivery failed';
    input.log?.warn({ user_id: input.user_id, err }, 'digest: email delivery failed');
    return { channel: 'email', message };
  } finally {
    transport.close();
  }
}

/** POST the webhook and/or send email. An empty digest is never delivered. */
export async function deliverDigest(input: DeliveryInput): Promise<DeliveryResult> {
  const delivered: DigestChannel[] = [];
  const errors: DigestError[] = [];
  if (digestIsEmpty(input.digest)) return { delivered, errors };

  if (input.webhook_url) {
    const error = await deliverWebhook(input);
    if (error) errors.push(error);
    else delivered.push('webhook');
  }
  if (smtpConfigured()) {
    const error = await deliverEmail(input);
    if (error) errors.push(error);
    else delivered.push('email');
  }
  return { delivered, errors };
}

function sameHourSlot(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate() &&
    a.getHours() === b.getHours()
  );
}

export interface DigestPassResult {
  sent: number;
  skipped: number;
  failed: number;
  overlapped: boolean;
}

let passRunning = false;

/**
 * One hourly digest pass. Enabled users whose server-local hour matches, and
 * who did not already receive the digest in this hour slot, get one delivery.
 * A failure never throws into the sweeper.
 */
export async function runDigestPass(
  now: Date = new Date(),
  prisma: PrismaClient = defaultPrisma,
  log?: DigestLogger,
): Promise<DigestPassResult> {
  if (passRunning) return { sent: 0, skipped: 0, failed: 0, overlapped: true };
  passRunning = true;
  try {
    const hour = now.getHours();
    const prefs = await prisma.digestPref.findMany({
      where: { enabled: true, hour },
      include: { user: true },
    });
    let sent = 0;
    let skipped = 0;
    let failed = 0;

    for (const pref of prefs) {
      if (pref.last_digest_at && sameHourSlot(pref.last_digest_at, now)) {
        skipped += 1;
        continue;
      }
      if (!pref.webhook_url && !smtpConfigured()) {
        skipped += 1;
        log?.info({ user_id: pref.user_id }, 'digest: no delivery channel configured — skipped');
        continue;
      }
      try {
        const digest = await collectDigest(
          prisma,
          { id: pref.user.id, username: pref.user.username },
          now,
          pref.last_digest_at,
        );
        if (digestIsEmpty(digest)) {
          skipped += 1;
          continue;
        }
        const result = await deliverDigest({
          digest,
          user_id: pref.user_id,
          webhook_url: pref.webhook_url,
          email: pref.user.email,
          log,
        });
        if (result.delivered.length > 0) {
          await prisma.digestPref.update({ where: { user_id: pref.user_id }, data: { last_digest_at: now } });
          sent += 1;
        } else {
          failed += 1;
        }
      } catch (err) {
        failed += 1;
        log?.error({ err, user_id: pref.user_id }, 'digest: pass failed for user');
      }
    }
    return { sent, skipped, failed, overlapped: false };
  } catch (err) {
    log?.error({ err }, 'digest: pass failed');
    return { sent: 0, skipped: 0, failed: 1, overlapped: false };
  } finally {
    passRunning = false;
  }
}
