/**
 * Share & settings per docs/03 (creator): share link mode/regeneration,
 * member list replacement, connections list/level/revoke.
 */
import { z } from 'zod/v4';
import { errorSchema, memberNameSchema, shareModeSchema, uuidSchema, type ContractRoute } from './common.js';

export const shareIdParamsSchema = z.object({ id: uuidSchema.describe('board id') });
export const connectionParamsSchema = z.object({
  id: uuidSchema.describe('board id'),
  user_id: uuidSchema.describe('connected account user id'),
});

export const shareBodySchema = z
  .object({
    mode: shareModeSchema.optional().describe('link mode: ro = read only, rw = read & write (live switch)'),
    regenerate: z.boolean().optional().describe('rotate the token — old link dies instantly (docs/01 §4.5)'),
  })
  .refine((v) => v.mode !== undefined || v.regenerate !== undefined, {
    message: 'provide mode and/or regenerate',
  });

export const shareResponseSchema = z.object({
  share_url: z
    .string()
    .describe('absolute share URL /b/<token>; the token is the credential — password-grade'),
  mode: shareModeSchema.describe('current link mode'),
  share_version: z.number().int().describe('increments on each regenerate'),
});

export const membersBodySchema = z.object({
  names: z
    .array(z.string().min(1).max(64))
    .max(200)
    .describe('replace the full assignee list; array order = position; idempotent'),
});

export const membersResponseSchema = z.object({
  member_names: z.array(memberNameSchema),
});

export const connectionSchema = z.object({
  user_id: uuidSchema.describe(
    'connected account user id — address this row with PUT/DELETE /connections/{user_id}',
  ),
  username: z.string().describe('connected account'),
  level: shareModeSchema.describe('captured at join time; creator can change it here'),
  created_at: z.string().datetime(),
});

export const connectionUpdateBodySchema = z.object({
  level: shareModeSchema.describe('new level for this connection: ro | rw'),
});

export const SHARE_ROUTES: ContractRoute[] = [
  {
    method: 'PUT',
    path: '/boards/:id/share',
    summary:
      'Set link mode live ({mode}) and/or regenerate the token ({regenerate:true}) — old link dies; logged-in connections keep their captured level.',
    tag: 'share',
    minLevel: 'creator',
    params: shareIdParamsSchema,
    body: shareBodySchema,
    okStatus: 200,
    okSchema: shareResponseSchema,
    sample: { mode: 'rw' },
  },
  {
    method: 'PUT',
    path: '/boards/:id/members',
    summary: 'Replace the member-name list (creator): order = position, small data, idempotent.',
    tag: 'share',
    minLevel: 'creator',
    params: shareIdParamsSchema,
    body: membersBodySchema,
    okStatus: 200,
    okSchema: membersResponseSchema,
    extraErrors: { '409': errorSchema.describe('cap_reached: member-name cap is 200 per board') },
    sample: { names: ['alice', 'bob'] },
  },
  {
    method: 'GET',
    path: '/boards/:id/connections',
    summary: 'Connected accounts (creator): {username, level, created_at} per connection.',
    tag: 'share',
    minLevel: 'creator',
    params: shareIdParamsSchema,
    okStatus: 200,
    okSchema: z.array(connectionSchema),
  },
  {
    method: 'PUT',
    path: '/boards/:id/connections/:user_id',
    summary: "Change a connection's level (creator): ro ↔ rw.",
    tag: 'share',
    minLevel: 'creator',
    params: connectionParamsSchema,
    body: connectionUpdateBodySchema,
    okStatus: 200,
    okSchema: connectionSchema,
    sample: { level: 'rw' },
  },
  {
    method: 'DELETE',
    path: '/boards/:id/connections/:user_id',
    summary: 'Revoke a connection (creator): the user drops back to plain anonymous link access.',
    tag: 'share',
    minLevel: 'creator',
    params: connectionParamsSchema,
    okStatus: 200,
    okSchema: z.object({ revoked: z.literal(true), user_id: uuidSchema }),
  },
];
