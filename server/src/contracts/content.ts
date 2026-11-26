/**
 * Content per docs/03 — cards (create/list/patch/move/delete/bulk) with the
 * four-field rule (docs/01 §4.2) and columns (create/patch/delete). Writes need
 * rw-level; columns are addressed BY NAME OR ID everywhere (docs/03 "Agent
 * friendliness" #3).
 */
import { z } from 'zod/v4';
import {
  cardSchema,
  columnSchema,
  deletionConfirmationSchema,
  errorSchema,
  uuidSchema,
  type ContractRoute,
} from './common.js';

export const boardIdParamsSchema = z.object({ id: uuidSchema.describe('board id') });
export const cardIdParamsSchema = z.object({ card_id: uuidSchema.describe('card id') });
export const columnIdParamsSchema = z.object({
  column_id: uuidSchema.describe('column id (by-name addressing is for the BODY, not the path)'),
});
export const commentIdParamsSchema = z.object({ comment_id: uuidSchema.describe('comment id') });

export const commentSchema = z.object({
  id: uuidSchema.describe('comment id'),
  body: z.string().min(1).max(2000),
  author_type: z
    .enum(['human', 'agent'])
    .describe('derived server-side from the credential; never accepted from the body'),
  author_label: z
    .string()
    .min(1)
    .max(64)
    .describe('display name: username | member name | anonymous | agent label'),
  created_at: z.string().datetime(),
});

export const exportedCommentSchema = commentSchema.extend({
  card_id: uuidSchema.describe('card this comment belongs to'),
});

export const createCommentBodySchema = z.object({
  body: z.string().min(1).max(2000).describe('plain text; a card holds at most 100 comments'),
  author_label: z.string().min(1).max(64).optional().describe('optional display-name override'),
});

/** column by name or id (docs/03 "Agent-friendliness contract" #3) */
export const columnRefSchema = z
  .string()
  .min(1)
  .max(80)
  .describe("column NAME or column id — agents think in human names ('To Do' works)");

export const tagNameSchema = z.string().trim().min(1).max(32);

/** Board-scoped tags: keep case as input, dedupe, cap 8 (docs/01 §4.2, round-1). */
export const tagsInputSchema = z
  .array(tagNameSchema)
  .max(8)
  .describe(
    'board-scoped tag names (≤8, deduped, empty strings rejected; new names get a hash-derived color)',
  )
  .transform((tags) => Array.from(new Set(tags)));

/** Plain calendar date YYYY-MM-DD; stored at UTC midnight (docs/01 §4.2). */
export const dueAtSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'due_at must be a calendar date YYYY-MM-DD')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, 'due_at must be a real calendar date YYYY-MM-DD')
  .nullable()
  .describe('optional deadline YYYY-MM-DD; null clears');

export const createCardBodySchema = z
  .object({
    title: z.string().min(1).max(200),
    description: z.string().max(5000).nullish().describe('plain multiline text'),
    assignee: z
      .string()
      .max(64)
      .nullish()
      .describe('STRICT member-name picker — must match a board member (docs/01 §4.2); else 422'),
    tags: tagsInputSchema.optional(),
    due_at: dueAtSchema.optional(),
    done: z.boolean().optional().describe('start already checked off (default false)'),
    column: columnRefSchema,
    client_ref: z
      .string()
      .max(128)
      .optional()
      .describe(
        'idempotency ref — same board+ref returns the EXISTING card (200), no duplicate (docs/02 §3)',
      ),
  })
  .passthrough()
  .describe('Cards always append to the END of the target column (round-1: no position field)');

export const patchCardBodySchema = z
  .object({
    title: z.string().min(1).max(200).optional(),
    description: z.string().max(5000).nullish().describe('set null to clear'),
    assignee: z.string().max(64).nullish().describe('strict member pick; null clears'),
    tags: tagsInputSchema.optional().describe('replace the tag list; [] clears'),
    due_at: dueAtSchema.optional().describe('set null to clear the deadline'),
    done: z.boolean().optional().describe('check the card off or reopen it without moving it'),
    expected_updated_at: z
      .string()
      .datetime()
      .optional()
      .describe(
        "optimistic concurrency: the card's updated_at you fetched; a mismatch is refused with 409 conflict",
      ),
  })
  .refine((v) => Object.keys(v).some((key) => key !== 'expected_updated_at'), {
    message: 'provide at least one mutable field',
  })
  .describe('subset of {title, description, assignee, tags, due_at, done} plus optional expected_updated_at');

/**
 * Move semantics (round-3): a card can be dropped ANYWHERE in a column, not just
 * at its end. `before`/`after` name the neighbouring card ids the client saw at
 * the drop point — the server computes a rank strictly between them, which keeps
 * the write independent of whatever else moved in the meantime. Omitting both
 * keeps the round-1 behaviour (append to the end) so existing agents and the MCP
 * tool are unaffected.
 */
export const moveCardBodySchema = z
  .object({
    column: columnRefSchema,
    before: z
      .string()
      .uuid()
      .nullish()
      .describe('card id that will sit ABOVE the moved card at the drop point'),
    after: z
      .string()
      .uuid()
      .nullish()
      .describe('card id that will sit BELOW the moved card at the drop point'),
  })
  .strict()
  .describe(
    'Move to a column (name or id). Omit before/after to append to the END (idempotent when already last); pass the drop neighbours to insert between two cards.',
  );

export const listCardsQuerySchema = z.object({
  assignee: z.string().max(64).optional().describe('filter by member name'),
  tag: z.string().max(32).optional(),
  column: columnRefSchema.optional().describe('filter: column name or id'),
});

export const bulkCardBodySchema = z.object({
  column: columnRefSchema,
  lines: z
    .array(z.string().min(1))
    .min(1)
    .max(500)
    .describe(
      'Quick fill (docs/01 §4.3): one non-empty line = one card, in input order, into the chosen column',
    ),
});

export const createColumnBodySchema = z.object({
  name: z.string().min(1).max(64).describe("UNIQUE per board — duplicate → 409 {error:'conflict'}"),
  position: z.number().int().optional(),
});

export const patchColumnBodySchema = z
  .object({
    name: z.string().min(1).max(64).optional().describe('must remain unique per board'),
    position: z.number().int().optional(),
  })
  .refine((v) => v.name !== undefined || v.position !== undefined, {
    message: 'provide name and/or position',
  });

const CONTENT_CAP_ERRORS = {
  '409': errorSchema.describe(
    'cap_reached (5,000 cards / 30 columns per board) or duplicate column name conflict',
  ),
} as const;

export const CONTENT_ROUTES: ContractRoute[] = [
  {
    method: 'POST',
    path: '/boards/:id/cards',
    summary:
      'Create a card (rw): title, optional description/assignee/tags/due_at/done, column by name or id. Always appends to the column end; returns the card.',
    tag: 'content',
    minLevel: 'rw',
    params: boardIdParamsSchema,
    body: createCardBodySchema,
    okStatus: 201,
    okSchema: cardSchema,
    extraErrors: {
      ...CONTENT_CAP_ERRORS,
      '422': errorSchema.describe("invalid_assignee — pick one of the board's member names"),
    },
    sample: { title: 'Set up repo', column: 'To Do' },
  },
  {
    method: 'GET',
    path: '/boards/:id/cards',
    summary: 'Convenience filtered card list — GET /state usually suffices (docs/03).',
    tag: 'content',
    minLevel: 'ro',
    params: boardIdParamsSchema,
    querystring: listCardsQuerySchema,
    okStatus: 200,
    okSchema: z.array(cardSchema),
  },
  {
    method: 'POST',
    path: '/boards/:id/cards/bulk',
    summary:
      'Quick fill (rw): one line = one card in the chosen column, order preserved. Returns the created cards.',
    tag: 'content',
    minLevel: 'rw',
    params: boardIdParamsSchema,
    body: bulkCardBodySchema,
    okStatus: 201,
    okSchema: z.object({ cards: z.array(cardSchema).describe('created cards in input order') }),
    extraErrors: { ...CONTENT_CAP_ERRORS },
    sample: { column: 'To Do', lines: ['task 1', 'task 2'] },
  },
  {
    method: 'PATCH',
    path: '/cards/:card_id',
    summary:
      'Update a subset of {title, description, assignee, tags, due_at, done} (rw). Optional expected_updated_at refuses stale writes with 409.',
    tag: 'content',
    minLevel: 'rw',
    params: cardIdParamsSchema,
    body: patchCardBodySchema,
    okStatus: 200,
    okSchema: cardSchema,
    extraErrors: {
      '422': errorSchema.describe("invalid_assignee — pick one of the board's member names"),
      '409': errorSchema.describe(
        'conflict: expected_updated_at does not match the stored card (re-fetch state)',
      ),
    },
    sample: { title: 'Renamed by contract test' },
  },
  {
    method: 'POST',
    path: '/cards/:card_id/move',
    summary:
      'Move a card (rw) to a column by name or id. Omit before/after to append to the END; pass the drop neighbours to insert between two cards.',
    tag: 'content',
    minLevel: 'rw',
    params: cardIdParamsSchema,
    body: moveCardBodySchema,
    okStatus: 200,
    okSchema: cardSchema,
    sample: { column: 'In Progress' },
  },
  {
    method: 'DELETE',
    path: '/cards/:card_id',
    summary: 'Hard-delete a card (rw) — no card archive in v1 (disposable spirit, docs/03).',
    tag: 'content',
    minLevel: 'rw',
    params: cardIdParamsSchema,
    okStatus: 200,
    okSchema: deletionConfirmationSchema,
  },
  {
    method: 'GET',
    path: '/cards/:card_id/comments',
    summary: "List a card's comments (ro), ordered created_at asc then id asc.",
    tag: 'content',
    minLevel: 'ro',
    params: cardIdParamsSchema,
    okStatus: 200,
    okSchema: z.array(commentSchema),
  },
  {
    method: 'POST',
    path: '/cards/:card_id/comments',
    summary:
      'Add a comment (rw). author_type is server-derived (key = agent, otherwise human); capped at 100 comments per card.',
    tag: 'content',
    minLevel: 'rw',
    params: cardIdParamsSchema,
    body: createCommentBodySchema,
    okStatus: 201,
    okSchema: commentSchema,
    extraErrors: {
      '409': errorSchema.describe('a card holds at most the 100-comment cap; delete old ones to make room'),
    },
    sample: { body: 'Handoff note for the next agent' },
  },
  {
    method: 'DELETE',
    path: '/comments/:comment_id',
    summary: 'Delete a comment (rw) — the author or the board creator may delete it.',
    tag: 'content',
    minLevel: 'rw',
    params: commentIdParamsSchema,
    okStatus: 200,
    okSchema: deletionConfirmationSchema,
  },
  {
    method: 'POST',
    path: '/boards/:id/columns',
    summary: 'Create a column (rw). Names are UNIQUE per board.',
    tag: 'content',
    minLevel: 'rw',
    params: boardIdParamsSchema,
    body: createColumnBodySchema,
    okStatus: 201,
    okSchema: columnSchema,
    extraErrors: {
      ...CONTENT_CAP_ERRORS,
      '409': errorSchema.describe('conflict: column names must be unique on a board'),
    },
    sample: { name: 'Blocked' },
  },
  {
    method: 'PATCH',
    path: '/columns/:column_id',
    summary: 'Rename / reorder a column (rw). Last-column delete is refused.',
    tag: 'content',
    minLevel: 'rw',
    params: columnIdParamsSchema,
    body: patchColumnBodySchema,
    okStatus: 200,
    okSchema: columnSchema,
    sample: { name: 'Doing' },
  },
  {
    method: 'DELETE',
    path: '/columns/:column_id',
    summary: 'Delete a column (rw) and its cards. Refused (409) when it is the last column.',
    tag: 'content',
    minLevel: 'rw',
    params: columnIdParamsSchema,
    okStatus: 200,
    okSchema: deletionConfirmationSchema,
    extraErrors: { '409': errorSchema.describe('last column of a board cannot be deleted') },
  },
];
