/**
 * SSE events stream (docs/02 §4) — GET /boards/{id}/events.
 * Available to any valid credential at RO level. Stub returns 501 until T6.
 */
import { z } from 'zod/v4';
import { type ContractRoute, uuidSchema } from './common.js';

export const boardIdParamsSchema = z.object({ id: uuidSchema.describe('board id') });

export const EVENTS_ROUTES: ContractRoute[] = [
  {
    method: 'GET',
    path: '/boards/:id/events',
    summary:
      'SSE stream: card.created|updated|moved|deleted, comment.created|deleted, column.*, board.updated|archived|restored|purged, snapshot.required. Presence events were removed in round-1. Keepalive 25s; Last-Event-ID replay honored.',
    tag: 'realtime',
    minLevel: 'ro',
    params: boardIdParamsSchema,
    okStatus: 200,
    okSchema: z.string().describe('text/event-stream frames'),
    okDescription:
      'text/event-stream. Keepalive ping every 25s; missed events replayed from Last-Event-ID. EventSource cannot set headers — clients stream via fetch with Bearer (docs/02 §5).',
  },
];
