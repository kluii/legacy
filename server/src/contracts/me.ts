/**
 * Account-pivot routes ("me" per docs/03): profile ping + account key lifecycle.
 * The key is shown ONCE (plaintext response) and stored SHA-256-hashed.
 */
import { z } from 'zod/v4';
import { errorSchema, type ContractRoute, uuidSchema } from './common.js';

export const meSchema = z.object({
  username: z.string(),
  email: z.string().email().nullable(),
  is_instance_admin: z.boolean().describe('first registered account only (docs/01 §1)'),
  key: z
    .object({
      last4: z.string().length(4).describe('last 4 chars of the account key (never the plaintext)'),
      created_at: z.string().datetime(),
    })
    .nullable()
    .describe("the account's active API key metadata; null until generated (docs/01 §4.7)"),
});

export const patchMeBodySchema = z.object({
  email: z
    .string()
    .email()
    .describe('new account email; stored but NOT verified in v1, unique across accounts'),
});

export const digestViewSchema = z.object({
  enabled: z.boolean().describe('opt-in daily digest; default OFF'),
  hour: z.number().int().min(0).max(23).describe('server-local hour (0..23) the digest is built'),
  webhook_url: z.string().nullable().describe('public https endpoint receiving digest.daily POSTs, or null'),
  email_ready: z.boolean().describe('true when the instance has SMTP configured (email delivery available)'),
  last_digest_at: z.string().datetime().nullable().describe('last successful delivery, or null'),
});

export const patchDigestBodySchema = z.object({
  enabled: z.boolean().optional(),
  hour: z.number().int().min(0).max(23).optional().describe('server-local hour 0..23'),
  webhook_url: z
    .string()
    .max(2048)
    .nullable()
    .optional()
    .describe('public https URL (same validator as board webhooks), or null to clear'),
});

export const digestTestResultSchema = z.object({
  delivered: z.array(z.enum(['webhook', 'email'])).describe('channels that accepted the digest'),
  errors: z
    .array(z.object({ channel: z.enum(['webhook', 'email']), message: z.string() }))
    .optional()
    .describe('per-channel failures; absent when every configured channel delivered'),
});

export const regeneratedKeySchema = z.object({
  key: z
    .string()
    .regex(/^klui_[A-Za-z0-9]{32}$/, 'klui_ + 32 base62 chars')
    .describe('PLAINTEXT — revealed once, never again; regenerating revokes the old key instantly'),
});

export const ME_ROUTES: ContractRoute[] = [
  {
    method: 'GET',
    path: '/me',
    summary: "Who am I — the agent 'ping': username, email, admin flag, current key metadata.",
    tag: 'me',
    minLevel: 'any',
    okStatus: 200,
    okSchema: meSchema,
  },
  {
    method: 'PATCH',
    path: '/me',
    summary:
      "Update the caller's own email (account holder: session cookie or account key; never a share token). No verification in v1.",
    tag: 'me',
    minLevel: 'any',
    body: patchMeBodySchema,
    okStatus: 200,
    okSchema: meSchema,
    extraErrors: { '409': errorSchema.describe('conflict: email is already taken') },
    sample: { email: 'agent@example.com' },
  },
  {
    method: 'POST',
    path: '/me/key/regenerate',
    summary:
      'Generate a fresh account API key (old one dies instantly). Plaintext shown once in THIS response.',
    tag: 'me',
    minLevel: 'any',
    okStatus: 200,
    okSchema: regeneratedKeySchema,
  },
  {
    method: 'DELETE',
    path: '/me/key',
    summary: 'Revoke the account API key (agent access off until regenerated).',
    tag: 'me',
    minLevel: 'any',
    okStatus: 200,
    okSchema: z.object({ revoked: z.literal(true) }),
  },
  {
    method: 'GET',
    path: '/me/digest',
    summary:
      'Daily digest preferences for the caller: enabled, hour, webhook_url, email_ready, last_digest_at.',
    tag: 'me',
    minLevel: 'any',
    okStatus: 200,
    okSchema: digestViewSchema,
  },
  {
    method: 'PATCH',
    path: '/me/digest',
    summary:
      'Update digest preferences (opt-in OFF by default). webhook_url must be a public https endpoint (same validator as board webhooks).',
    tag: 'me',
    minLevel: 'any',
    body: patchDigestBodySchema,
    okStatus: 200,
    okSchema: digestViewSchema,
    extraErrors: {
      '400': errorSchema.describe('bad_request: hour outside 0..23 or non-public http webhook URL'),
    },
    sample: { enabled: true, hour: 8, webhook_url: 'https://example.com/klui-digest' },
  },
  {
    method: 'POST',
    path: '/me/digest/test',
    summary:
      'Build the current digest and deliver it right now (webhook and/or email). Does not move last_digest_at.',
    tag: 'me',
    minLevel: 'any',
    okStatus: 200,
    okSchema: digestTestResultSchema,
  },
];

export const ME_ID_SCHEMA = uuidSchema;
