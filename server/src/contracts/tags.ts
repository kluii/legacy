/**
 * Board tag palette (round-1, docs/03): GET is readable by any participant;
 * PUT is creator-only and upserts `{name: "#hex"}` (empty color = keep).
 */
import { z } from 'zod/v4';
import { tagSchema, uuidSchema, type ContractRoute } from './common.js';

export const tagBoardParamsSchema = z.object({ id: uuidSchema.describe('board id') });

const paletteColorSchema = z
  .string()
  .regex(/^(#[0-9a-fA-F]{6})?$/, 'color must be #rrggbb or empty (keep)')
  .describe('#rrggbb color; empty keeps the current (or derived) color');

export const tagPaletteBodySchema = z
  .record(z.string().trim().min(1).max(32), paletteColorSchema)
  .refine((value) => Object.keys(value).length <= 200, { message: 'at most 200 palette entries' })
  .describe('tag name → #rrggbb color; an empty color keeps the current (or derived) color');

export const TAGS_ROUTES: ContractRoute[] = [
  {
    method: 'GET',
    path: '/boards/:id/tags',
    summary:
      'Board tag palette: [{name, color}] for every tag used on cards or pre-created by the creator (ro).',
    tag: 'boards',
    minLevel: 'ro',
    params: tagBoardParamsSchema,
    okStatus: 200,
    okSchema: z.array(tagSchema),
  },
  {
    method: 'PUT',
    path: '/boards/:id/tags',
    summary:
      'Upsert the board tag palette (creator): {name: color}; empty color keeps the current/derived color.',
    tag: 'boards',
    minLevel: 'creator',
    params: tagBoardParamsSchema,
    body: tagPaletteBodySchema,
    okStatus: 200,
    okSchema: z.array(tagSchema),
    sample: { infra: '#6798ff' },
  },
];
