/**
 * Self-service password reset (Phase 4): email request → single-use one-hour
 * token → confirm. Three rules that make it safe:
 *
 * 1. The request route answers IDENTICALLY whether the address exists (no
 *    account enumeration); it refuses cleanly (503) when SMTP is not configured
 *    instead of silently doing nothing.
 * 2. The plaintext token travels by email only; the row holds the SHA-256 hash.
 * 3. A successful reset sets users.password_changed_at — every session issued
 *    BEFORE that instant stops verifying (plugins/auth.ts checks it), so a
 *    stolen session does not survive the password change.
 */
import { randomBytes } from 'node:crypto';
import nodemailer from 'nodemailer';
import type { PrismaClient, User } from '@prisma/client';
import { httpError } from '../lib/errors.js';
import { baseUrl } from '../lib/base-url.js';
import { smtpConfigured } from './digest/index.js';
import { hashSecret } from './secrets.js';
import { hashPassword } from './users.js';

export const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

/** Email unavailable without the full SMTP set — refuse BEFORE mutating anything. */
export function assertResetDeliveryConfigured(): void {
  if (!smtpConfigured()) {
    throw httpError(
      503,
      'email_unavailable',
      'password reset by email is not configured on this instance (all KLUI_SMTP_* vars are required); ask the instance admin for a manual reset',
    );
  }
}

export function resetLink(token: string, base?: string): string {
  return `${base ?? baseUrl()}/auth?reset=${encodeURIComponent(token)}`;
}

async function sendResetEmail(to: string, link: string): Promise<void> {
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
      to,
      subject: 'Klui — password reset',
      text: `Reset your password here (one use, expires in one hour):\n\n${link}\n\nIf this was not you, ignore this email.`,
    });
  } finally {
    transport.close();
  }
}

/**
 * Create + mail a reset token when the email is registered. Best-effort on the
 * SMTP hop: the row exists even if the mail bounces — the caller always gets
 * the same 200, and the error is only logged.
 */
export async function requestPasswordReset(
  prisma: PrismaClient,
  email: string,
  log?: { warn: (obj: Record<string, unknown>, msg: string) => void },
): Promise<void> {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) return; // identical response path — nothing reveals the mismatch
  const token = `klp_${randomBytes(32).toString('base64url')}`;
  await prisma.passwordResetToken.create({
    data: {
      user_id: user.id,
      token_hash: hashSecret(token),
      expires_at: new Date(Date.now() + RESET_TOKEN_TTL_MS),
    },
  });
  try {
    await sendResetEmail(email, resetLink(token));
  } catch (err) {
    log?.warn({ err }, 'password reset email could not be delivered');
  }
}

const INVALID_TOKEN_HINT = 'this reset link is invalid, expired or already used — request a fresh one';

/** Confirm: verify the token, set the password, bury every live session. */
export async function confirmPasswordReset(
  prisma: PrismaClient,
  input: { token: string; password: string },
): Promise<User> {
  const row = await prisma.passwordResetToken.findUnique({
    where: { token_hash: hashSecret(input.token) },
  });
  if (!row || row.used_at || row.expires_at.getTime() < Date.now()) {
    throw httpError(400, 'invalid_token', INVALID_TOKEN_HINT);
  }
  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: row.user_id },
      data: { password_hash: await hashPassword(input.password), password_changed_at: now },
    });
    await tx.passwordResetToken.update({ where: { id: row.id }, data: { used_at: now } });
    return user;
  });
}
