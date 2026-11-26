/** Card tools: list_cards, create_card, bulk_create_cards, update_card, move_card, delete_card. */
import { z } from 'zod/v4';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { httpError } from '../../lib/errors.js';
import { cardView } from '../../lib/serialize.js';
import { bus } from '../../realtime/bus.js';
import {
  bulkCreateCards,
  createCard,
  deleteCard,
  getCard,
  listCards,
  moveCard,
  updateCard,
} from '../../services/cards/index.js';
import { assertWritable, guarded, resolveBoard, type McpContext } from '../context.js';

/** First column of the board, or the given column ref — cards append to a column. */
export async function targetColumn(ctx: McpContext, boardId: string, column?: string): Promise<string> {
  const first = column
    ? column
    : (
        await ctx.prisma.column.findFirst({
          where: { board_id: boardId },
          orderBy: { position: 'asc' },
        })
      )?.name;
  if (!first) throw httpError(409, 'conflict', 'this board has no column; add one with add_column');
  return first;
}

/** Cards must live on the resolved board — a foreign id is a silent not_found. */
export async function cardOnBoard(ctx: McpContext, cardId: string, boardId: string) {
  const card = await getCard(ctx.prisma, cardId);
  if (card.board_id !== boardId) {
    throw httpError(404, 'not_found', 'card is not on this board; check get_board');
  }
  return card;
}

export function registerCardTools(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    'list_cards',
    {
      description:
        "Filtered card list. Cards have: title, optional description, optional assignee (strictly one of the board's member names), tags (max 8), optional due date.",
      inputSchema: {
        board: z.string().describe('board name or id'),
        column: z.string().optional().describe('column name or id'),
        assignee: z.string().optional(),
        tag: z.string().optional(),
        text: z.string().optional().describe('case-insensitive substring over title/description'),
      },
    },
    ({ board, column, assignee, tag, text }) =>
      guarded(async () => {
        const access = await resolveBoard(ctx, board);
        const cards = await listCards(ctx.prisma, access.board.id, { column, assignee, tag });
        const needle = text?.toLowerCase();
        return cards
          .filter(
            (card) => !needle || `${card.title} ${card.description ?? ''}`.toLowerCase().includes(needle),
          )
          .map(cardView);
      }),
  );

  server.registerTool(
    'create_card',
    {
      description:
        "Create a card (rw), always appended to the END of the column. column defaults to the board's first column; column accepts a name or id. assignee must be one of list_members. tags: max 8 board-scoped names, deduped, new names allowed. due_at: YYYY-MM-DD calendar date. done: start checked off. client_ref makes the call idempotent (same ref returns the existing card).",
      inputSchema: {
        board: z.string().describe('board name or id'),
        title: z.string().min(1).max(200).describe('short, self-explanatory'),
        description: z.string().max(5000).optional(),
        assignee: z.string().max(64).optional().describe('must match list_members'),
        tags: z
          .array(z.string().trim().min(1).max(32))
          .max(8)
          .optional()
          .describe('up to 8 tags; new names get a hash-derived color'),
        due_at: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable()
          .optional()
          .describe('deadline YYYY-MM-DD'),
        done: z.boolean().optional().describe('start already checked off (default false)'),
        column: z.string().optional().describe('column name or id; default first column'),
        client_ref: z.string().max(128).optional(),
      },
    },
    ({ board, title, description, assignee, tags, due_at, done, column, client_ref }) =>
      guarded(async () => {
        const access = await resolveBoard(ctx, board);
        assertWritable(access);
        const first = await targetColumn(ctx, access.board.id, column);
        const { card, existed } = await createCard(ctx.prisma, access.board.id, {
          title,
          description,
          assignee,
          tags,
          due_at,
          done,
          column: first,
          client_ref,
        });
        if (!existed)
          await bus.publish(access.board.id, 'card.created', { card: cardView(card) }, true, ctx.actor);
        return cardView(card);
      }),
  );

  server.registerTool(
    'bulk_create_cards',
    {
      description:
        'Create up to 100 cards in one call (rw), appended in input order to a column (default first). Each item: title, optional description, tags (≤8), due_at (YYYY-MM-DD), assignee (member name), done. Returns {cards}.',
      inputSchema: {
        board: z.string().describe('board name or id'),
        column: z.string().optional().describe('column name or id; default first column'),
        items: z
          .array(
            z.object({
              title: z.string().min(1).max(200),
              description: z.string().max(5000).optional(),
              tags: z.array(z.string().trim().min(1).max(32)).max(8).optional(),
              due_at: z
                .string()
                .regex(/^\d{4}-\d{2}-\d{2}$/)
                .optional(),
              assignee: z.string().max(64).optional(),
              done: z.boolean().optional(),
            }),
          )
          .min(1)
          .max(100),
      },
    },
    ({ board, column, items }) =>
      guarded(async () => {
        const access = await resolveBoard(ctx, board);
        assertWritable(access);
        const first = await targetColumn(ctx, access.board.id, column);
        const cards = await bulkCreateCards(ctx.prisma, access.board.id, first, items);
        for (const card of cards)
          await bus.publish(access.board.id, 'card.created', { card: cardView(card) }, true, ctx.actor);
        return { cards: cards.map(cardView) };
      }),
  );

  server.registerTool(
    'update_card',
    {
      description:
        'Update card fields (rw): title, description, assignee, tags, due_at, done. assignee must be a board member name. tags replaces the list ([] clears). due_at is YYYY-MM-DD or null. done=true checks the card off in place (the card keeps its column); done=false reopens it. Last-write-wins.',
      inputSchema: {
        board: z.string().describe('board name or id'),
        card_id: z.string().uuid(),
        title: z.string().min(1).max(200).optional(),
        description: z.string().max(5000).nullable().optional(),
        assignee: z.string().max(64).nullable().optional(),
        tags: z.array(z.string().trim().min(1).max(32)).max(8).optional(),
        due_at: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable()
          .optional(),
        done: z.boolean().optional(),
        expected_updated_at: z
          .string()
          .datetime()
          .optional()
          .describe("the card's updated_at you fetched; a mismatch returns conflict"),
      },
    },
    ({ board, card_id, expected_updated_at, ...patch }) =>
      guarded(async () => {
        const access = await resolveBoard(ctx, board);
        assertWritable(access);
        const card = await cardOnBoard(ctx, card_id, access.board.id);
        if (Object.keys(patch).length === 0) {
          throw httpError(400, 'bad_request', 'provide at least one mutable field');
        }
        const updated = await updateCard(ctx.prisma, card, { ...patch, expected_updated_at });
        await bus.publish(access.board.id, 'card.updated', { card: cardView(updated) }, true, ctx.actor);
        return cardView(updated);
      }),
  );

  server.registerTool(
    'move_card',
    {
      description:
        'Move a card (rw) to a column by name or id. Omit before/after to append to the END (idempotent when the card is already last); pass the drop neighbours (card ids, as get_board returns them) to insert the card between two cards.',
      inputSchema: {
        board: z.string().describe('board name or id'),
        card_id: z.string().uuid(),
        column: z.string().describe('column name or id'),
        before: z
          .string()
          .uuid()
          .nullish()
          .describe('card id that will sit ABOVE the moved card at the drop point'),
        after: z.string().uuid().nullish().describe('card id that will sit BELOW the moved card'),
      },
    },
    ({ board, card_id, column, before, after }) =>
      guarded(async () => {
        const access = await resolveBoard(ctx, board);
        assertWritable(access);
        const card = await cardOnBoard(ctx, card_id, access.board.id);
        const moved = await moveCard(ctx.prisma, card, { column, before, after });
        if (moved.changed)
          await bus.publish(access.board.id, 'card.moved', { card: cardView(moved.card) }, true, ctx.actor);
        return cardView(moved.card);
      }),
  );

  server.registerTool(
    'delete_card',
    {
      description: 'Hard-delete a card (rw). No card archive in Klui.',
      inputSchema: { board: z.string().describe('board name or id'), card_id: z.string().uuid() },
    },
    ({ board, card_id }) =>
      guarded(async () => {
        const access = await resolveBoard(ctx, board);
        assertWritable(access);
        const card = await cardOnBoard(ctx, card_id, access.board.id);
        await deleteCard(ctx.prisma, card.id);
        await bus.publish(access.board.id, 'card.deleted', { id: card.id }, true, ctx.actor);
        return { deleted: true, id: card.id };
      }),
  );
}
