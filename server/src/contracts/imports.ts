/**
 * Imports (round-5): the switching path. A versioned Klui round-trip restore
 * and a bounded Trello board-JSON import, both with explicit loss reports.
 * Uploaded content is DATA: no URL is fetched and no markup is interpreted.
 */
import { z } from 'zod/v4';
import { boardDetailSchema, errorSchema, type ContractRoute } from './common.js';
import { exportJsonSchema } from './exports.js';

export const importLossSchema = z.object({
  item: z.string().describe('what was not imported'),
  reason: z.string().describe('plain fact: why it was not imported'),
});

export const importedCountsSchema = z.object({
  columns: z.number().int().nonnegative(),
  cards: z.number().int().nonnegative(),
  members: z.number().int().nonnegative(),
  comments: z.number().int().nonnegative(),
});

const importArchiveAfterDaysSchema = z
  .number()
  .int()
  .positive()
  .nullable()
  .optional()
  .describe('archive after N days; absent or null = Never (never applied from operator defaults)');

export const kluiImportBodySchema = z.object({
  data: exportJsonSchema.describe(
    'a Klui export.json document, validated by the SAME schema GET /boards/:id/export.json uses',
  ),
  board_name: z.string().min(1).max(120).optional().describe('override the exported board name'),
  archive_after_days: importArchiveAfterDaysSchema,
});

const trelloDataSchema = z
  .unknown()
  .describe('raw Trello board JSON — parsed and bounded server-side, never executed');

export const trelloImportBodySchema = z.object({
  data: trelloDataSchema,
  board_name: z.string().min(1).max(120).optional().describe('override the Trello board name'),
});

export const trelloReportSchema = z.object({
  source: z.literal('trello'),
  board_name: z.string().describe('board name the import would use'),
  columns: z.number().int().nonnegative(),
  cards: z.number().int().nonnegative(),
  labels: z.number().int().nonnegative().describe('tag palette entries derived from Trello labels'),
  members: z.number().int().nonnegative(),
  comments: z.number().int().nonnegative(),
  counts: importedCountsSchema,
  note: z.string(),
  notes: z.array(z.string()),
  losses: z.array(importLossSchema),
  truncated_actions: z
    .boolean()
    .describe('true when the export held exactly 1,000 actions (Trello export limit reached)'),
});

export const kluiImportResponseSchema = z.object({
  board: boardDetailSchema,
  imported: importedCountsSchema,
  losses: z.array(importLossSchema),
});

export const trelloPreviewResponseSchema = trelloReportSchema.extend({
  report: trelloReportSchema,
  counts: importedCountsSchema,
});

export const trelloImportResponseSchema = kluiImportResponseSchema.extend({
  report: trelloReportSchema,
});

const IMPORT_CAP_ERRORS = {
  '409': errorSchema.describe('cap_reached or validation conflict'),
  '413': errorSchema.describe('payload_too_large: import bodies are capped at 5 MB'),
} as const;

export const IMPORTS_ROUTES: ContractRoute[] = [
  {
    method: 'POST',
    path: '/boards/import/klui',
    summary:
      'Restore a Klui export.json into a NEW board owned by the caller (account session or account key; board keys and share tokens refused).',
    tag: 'boards',
    minLevel: 'any',
    body: kluiImportBodySchema,
    okStatus: 201,
    okSchema: kluiImportResponseSchema,
    extraErrors: { ...IMPORT_CAP_ERRORS },
    sample: {
      data: {
        id: '7d1a3aa0-f7ce-4a56-9f3d-9d8cb6b83bf5',
        name: 'Imported',
        level: 'creator',
        archived: false,
        archive_after_days: null,
        archive_at: null,
        archived_at: null,
        columns: [],
        cards: [],
        member_names: [],
        tag_colors: [],
        comments: [],
      },
      board_name: 'Restored board',
    },
  },
  {
    method: 'POST',
    path: '/boards/import/trello/preview',
    summary: 'Preview a Trello board JSON: returns the report and counts, creates NOTHING.',
    tag: 'boards',
    minLevel: 'any',
    body: trelloImportBodySchema,
    okStatus: 200,
    okSchema: trelloPreviewResponseSchema,
    extraErrors: { ...IMPORT_CAP_ERRORS },
    sample: { data: { name: 'Trello board', lists: [], cards: [] } },
  },
  {
    method: 'POST',
    path: '/boards/import/trello',
    summary:
      'Import a Trello board JSON into a NEW board owned by the caller; returns the same report as the preview plus the created board.',
    tag: 'boards',
    minLevel: 'any',
    body: trelloImportBodySchema,
    okStatus: 201,
    okSchema: trelloImportResponseSchema,
    extraErrors: { ...IMPORT_CAP_ERRORS },
    sample: { data: { name: 'Trello board', lists: [], cards: [] } },
  },
];
