/**
 * Instance admin (docs/03, round-1 + round-3): the first registered account can
 * list users (ids included for admin actions) and reset an account's password
 * (recovery when the owner is locked out — no email delivery exists by design).
 * Board content stays untouchable to instance admins.
 */
import { z } from 'zod/v4';
import { errorSchema, type ContractRoute, uuidSchema } from './common.js';

export const adminUserSchema = z.object({
  id: uuidSchema.describe('account id — target value for admin actions (round-3)'),
  username: z.string(),
  email: z.string().nullable(),
  is_instance_admin: z.boolean(),
  created_at: z.string().datetime(),
});

export const adminResetBodySchema = z.object({
  password: z
    .string()
    .min(8)
    .max(64)
    .describe('the new password to set — the admin picked it and gives it to the owner out of band'),
});

export const ADMIN_ROUTES: ContractRoute[] = [
  {
    method: 'GET',
    path: '/admin/users',
    summary: 'Instance admin only: all accounts as {id, username, email, is_instance_admin, created_at}.',
    tag: 'me',
    minLevel: 'any',
    okStatus: 200,
    okSchema: z.array(adminUserSchema),
    extraErrors: { '403': errorSchema.describe('forbidden: caller is not the instance admin') },
  },
  {
    method: 'POST',
    path: '/admin/users/:id/password-reset',
    summary:
      'Instance admin only (round-3 recovery): set a new password for an account. Existing sessions stay valid; the admin hands the password to the owner out of band.',
    tag: 'me',
    minLevel: 'any',
    params: z.object({ id: uuidSchema }),
    body: adminResetBodySchema,
    okStatus: 200,
    okSchema: z.object({ ok: z.literal(true) }),
    extraErrors: {
      '403': errorSchema.describe('forbidden: caller is not the instance admin'),
      '404': errorSchema.describe('not_found: no such account (the list route returns the ids)'),
    },
    sample: { password: 'temporary-pass-1' },
  },
];
