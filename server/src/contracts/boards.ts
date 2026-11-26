/**
 * Boards per docs/03: list/create, state, meta, lifecycle (archive/restore/delete),
 * exports and SSE events live in their own files (exports.ts, events.ts).
 */
import { z } from 'zod/v4';
import {
  archiveAfterDaysSchema,
  archiveOnSchema,
  boardDetailSchema,
  boardSummarySchema,
  boardWithArchiveSchema,
  deletionConfirmationSchema,
  errorSchema,
  shareModeSchema,
  stateSchema,
  uuidSchema,
  type ContractRoute,
} from './common.js';

export const boardIdParamsSchema = z.object({ id: uuidSchema.describe('board id') });

export const createBoardBodySchema = z
  .object({
    name: z.string().min(1).max(120).describe('project name — becomes board title + slug'),
    members: z
      .array(z.string().min(1).max(64))
      .min(1)
      .max(200)
      .describe(
        'creator-managed assignee names (docs/01 §4.4) — the ONLY valid card assignees; cap 200/board',
      ),
    archive_after_days: archiveAfterDaysSchema.optional(),
    archive_on: archiveOnSchema.optional(),
    template: z
      .enum(['classic', 'review', 'blank'])
      .optional()
      .describe(
        'column preset: classic (To Do / In Progress / Done, default), review (+ Review column and a review tag) or blank (empty board)',
      ),
  })
  .refine((v) => !(v.archive_after_days && v.archive_on), {
    message: 'set archive_after_days OR archive_on, not both (docs/01 §2)',
  });

export const metaBodySchema = z
  .object({
    name: z.string().min(1).max(120).optional().describe('rename'),
    archive_after_days: archiveAfterDaysSchema.optional().describe('reschedule preset; null = Never'),
    archive_on: archiveOnSchema.optional().describe('reschedule to a custom date (23:59:59 UTC)'),
  })
  .refine((v) => !(v.archive_after_days != null && v.archive_on != null), {
    message: 'set archive_after_days OR archive_on, not both (docs/01 §2)',
  });

export const restoreBodySchema = z
  .object({
    archive_after_days: archiveAfterDaysSchema
      .optional()
      .describe('re-picked preset, pre-filled with the original (docs/01 §2)'),
    archive_on: archiveOnSchema.optional(),
  })
  .refine((v) => !(v.archive_after_days != null && v.archive_on != null), {
    message: 'set archive_after_days OR archive_on, not both (docs/01 §2)',
  });

// Board-scoped agent keys (round-4): creator-issued klub_ tokens with ro|rw reach,
// optional label and optional TTL (1..365 days). Plaintext revealed ONCE at mint.
export const boardKeyBodySchema = z.object({
  level: shareModeSchema.describe('the access this key grants: ro|rw'),
  label: z.string().min(1).max(64).nullish().describe("optional note, e.g. the agent's name"),
  expires_in_days: z
    .number()
    .int()
    .min(1)
    .max(365)
    .nullish()
    .describe('optional TTL in days; absent = until revoked'),
});

export const boardKeyParamsSchema = z.object({
  id: uuidSchema,
  key_id: uuidSchema.describe('board key id from GET /boards/:id/keys'),
});

export const boardKeySchema = z.object({
  id: uuidSchema,
  level: shareModeSchema,
  label: z.string().nullable(),
  last4: z.string().length(4).describe('last 4 plaintext chars — never the full key'),
  created_at: z.string().datetime(),
  last_used_at: z.string().datetime().nullable(),
  expires_at: z.string().datetime().nullable(),
  revoked_at: z.string().datetime().nullable(),
});

export const boardKeyIssuedSchema = boardKeySchema.extend({
  key: z
    .string()
    .regex(/^klub_[A-Za-z0-9]{32}$/, 'klub_ + 32 base62 chars')
    .describe('PLAINTEXT — revealed once, never again'),
});

export const webhookBodySchema = z.object({
  url: z.string().max(2048).describe('public https:// endpoint; localhost/private hosts are refused'),
});

export const webhookSchema = z.object({
  url: z.string(),
  created_at: z.string().datetime(),
  last_delivery_at: z.string().datetime().nullable().describe('last delivery attempt (success or failure)'),
  last_status: z
    .number()
    .int()
    .nullable()
    .describe('last HTTP status the target answered; 0 = network error'),
});

export const BOARDS_ROUTES: ContractRoute[] = [
  {
    method: 'GET',
    path: '/boards',
    summary:
      'Boards accessible to the caller: {id, name, role: creator|rw|ro, archived?}. One page, no pagination.',
    tag: 'boards',
    minLevel: 'any',
    okStatus: 200,
    okSchema: z.array(boardSummarySchema),
    okDescription:
      'Owned boards (role creator) + connected boards only — nothing else exists for this credential.',
  },
  {
    method: 'POST',
    path: '/boards',
    summary:
      'Create a board (account holder): name, member names, archive-after, optional template (classic|review|blank). Seeds columns per template (blank = empty board).',
    tag: 'boards',
    minLevel: 'any',
    body: createBoardBodySchema,
    okStatus: 201,
    okSchema: boardDetailSchema,
    extraErrors: { '409': errorSchema.describe('cap_reached or validation conflict (docs/02 §6)') },
    sample: { name: 'Launch checklist', members: ['alice', 'bob'], archive_after_days: 20 },
  },
  {
    method: 'GET',
    path: '/boards/:id/state',
    summary:
      'FULL board in ONE payload: columns, cards, member names, my level, archive info, tag palette. One call then subscribe to /events.',
    tag: 'boards',
    minLevel: 'ro',
    params: boardIdParamsSchema,
    okStatus: 200,
    okSchema: stateSchema,
  },
  {
    method: 'PUT',
    path: '/boards/:id/meta',
    summary:
      'Board settings (creator): rename and/or reschedule archiving (absolute UTC — presets now+Nd, custom date at 23:59:59 UTC).',
    tag: 'boards',
    minLevel: 'creator',
    params: boardIdParamsSchema,
    body: metaBodySchema.nullish(),
    okStatus: 200,
    okSchema: boardWithArchiveSchema,
  },
  {
    method: 'POST',
    path: '/boards/:id/archive',
    summary:
      'Archive now (creator). Archived = read-only; exports stay available; purge 30 days after archived_at.',
    tag: 'boards',
    minLevel: 'creator',
    params: boardIdParamsSchema,
    okStatus: 200,
    okSchema: boardWithArchiveSchema,
  },
  {
    method: 'POST',
    path: '/boards/:id/restore',
    summary:
      'Restore an archived board (creator) → ACTIVE; re-pick archive-after (body optional, pre-filled with the original client-side).',
    tag: 'boards',
    minLevel: 'creator',
    params: boardIdParamsSchema,
    body: restoreBodySchema.nullish(),
    okStatus: 200,
    okSchema: boardWithArchiveSchema,
  },
  {
    method: 'DELETE',
    path: '/boards/:id',
    summary:
      'Delete now (creator): hard-purge board + columns + cards + member names + connections + events in one transaction. No trash bin.',
    tag: 'boards',
    minLevel: 'creator',
    params: boardIdParamsSchema,
    okStatus: 200,
    okSchema: deletionConfirmationSchema,
  },
  // -- Board-scoped agent keys (round-4): creator-issued klub_ tokens, one board reach --
  {
    method: 'POST',
    path: '/boards/:id/keys',
    summary:
      'Issue a board-scoped agent key (creator): klub_ token reaching ONLY this board at ro|rw, optional label + TTL. Plaintext shown once in THIS response.',
    tag: 'boards',
    minLevel: 'creator',
    params: boardIdParamsSchema,
    body: boardKeyBodySchema,
    okStatus: 201,
    okSchema: boardKeyIssuedSchema,
    extraErrors: { '409': errorSchema.describe('cap_reached: at most 20 active keys per board') },
    sample: { level: 'ro', label: 'review-agent', expires_in_days: 14 },
  },
  {
    method: 'GET',
    path: '/boards/:id/keys',
    summary:
      "List the board's agent keys (creator): metadata only {id, level, label, last4, created_at, last_used_at, expires_at, revoked_at}.",
    tag: 'boards',
    minLevel: 'creator',
    params: boardIdParamsSchema,
    okStatus: 200,
    okSchema: z.array(boardKeySchema),
  },
  // -- Outbound webhook (wave 2): exactly one per board, creator-managed --
  {
    method: 'PUT',
    path: '/boards/:id/webhook',
    summary:
      "Set or replace the board's single outbound webhook (creator). Public https:// only; http/localhost/private hosts → 400.",
    tag: 'boards',
    minLevel: 'creator',
    params: boardIdParamsSchema,
    body: webhookBodySchema,
    okStatus: 200,
    okSchema: webhookSchema,
    extraErrors: {
      '400': errorSchema.describe('bad_request: webhook URL must be a public https:// endpoint'),
    },
    sample: { url: 'https://example.com/hooks/klui' },
  },
  {
    method: 'GET',
    path: '/boards/:id/webhook',
    summary:
      'Read the board webhook metadata (creator): url + created_at + last_delivery_at + last_status; {webhook:null} when unset.',
    tag: 'boards',
    minLevel: 'creator',
    params: boardIdParamsSchema,
    okStatus: 200,
    okSchema: z.union([webhookSchema, z.object({ webhook: z.null() })]),
  },
  {
    method: 'DELETE',
    path: '/boards/:id/webhook',
    summary: 'Revoke the board webhook (creator) — deliveries stop immediately.',
    tag: 'boards',
    minLevel: 'creator',
    params: boardIdParamsSchema,
    okStatus: 200,
    okSchema: z.object({ revoked: z.literal(true) }),
  },
  {
    method: 'DELETE',
    path: '/boards/:id/keys/:key_id',
    summary: 'Revoke a board key (creator): the klub_ token dies instantly on its next use.',
    tag: 'boards',
    minLevel: 'creator',
    params: boardKeyParamsSchema,
    okStatus: 200,
    okSchema: z.object({ revoked: z.literal(true), id: uuidSchema }),
    extraErrors: { '404': errorSchema.describe('not_found: no such active board key') },
    sample: {},
  },
];
