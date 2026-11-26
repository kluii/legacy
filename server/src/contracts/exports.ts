/**
 * Exports (docs/03 + docs/01 §4.6) — available to ANY participant with read
 * access while the board is visible (archived included).
 */
import { z } from 'zod/v4';
import { stateSchema, type ContractRoute, uuidSchema } from './common.js';
import { exportedCommentSchema } from './content.js';

export const boardIdParamsSchema = z.object({ id: uuidSchema.describe('board id') });

/** Export-only extension: state stays stable, comments ride alongside it. */
export const exportJsonSchema = stateSchema.extend({
  comments: z
    .array(exportedCommentSchema)
    .describe('all comments on the board, ordered created_at asc then id asc'),
});

export const EXPORTS_ROUTES: ContractRoute[] = [
  {
    method: 'GET',
    path: '/boards/:id/export.md',
    summary:
      "Markdown export: '# Project' → '## Column' → '- [x] **tag1, tag2** Title — @[member] — due YYYY-MM-DD' with description indented (docs/01 §4.6). The leading checkbox is GFM task-list syntax and mirrors the card's done flag.",
    tag: 'exports',
    minLevel: 'ro',
    params: boardIdParamsSchema,
    okStatus: 200,
    okSchema: z.string().describe('text/markdown export body'),
  },
  {
    method: 'GET',
    path: '/boards/:id/export.json',
    summary: 'JSON export — mirrors the /state payload plus a top-level comments array (docs/01 §4.6).',
    tag: 'exports',
    minLevel: 'ro',
    params: boardIdParamsSchema,
    okStatus: 200,
    okSchema: exportJsonSchema,
  },
];
