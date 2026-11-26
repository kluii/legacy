/**
 * Card CRUD + moves. Position arithmetic (rank gaps, renumbering, neighbour-based
 * inserts) lives in cards/positions.ts; the pure rank math is lib/rank.ts.
 */
import type { Card, Column, PrismaClient } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { httpError } from '../../lib/errors.js';
import { renumberPositions } from '../../lib/rank.js';
import { CAPS } from '../boards.js';
import { dueDate } from '../tags.js';
import { insertBetween, insertPosition, ordered, RANK_STEP } from './positions.js';

export interface CardInput {
  title: string;
  description?: string | null;
  assignee?: string | null;
  tags?: string[];
  due_at?: string | null;
  done?: boolean;
  column: string;
  client_ref?: string;
}

export async function resolveColumn(prisma: PrismaClient, boardId: string, ref: string): Promise<Column> {
  const column = await prisma.column.findFirst({
    where: { board_id: boardId, OR: [{ id: ref }, { name: ref }] },
  });
  if (!column) {
    throw httpError(
      404,
      'not_found',
      `column "${ref}" does not exist on this board; use a column name from GET /boards/:id/state`,
    );
  }
  return column;
}

async function assertAssignee(
  prisma: PrismaClient,
  boardId: string,
  assignee: string | null | undefined,
): Promise<void> {
  if (assignee == null) return;
  const member = await prisma.memberName.findUnique({
    where: { board_id_name: { board_id: boardId, name: assignee } },
  });
  if (member) return;
  const members = await prisma.memberName.findMany({
    where: { board_id: boardId },
    orderBy: { position: 'asc' },
    select: { name: true },
  });
  const list = members.map((m) => m.name).join(', ') || '(no member names configured)';
  throw httpError(422, 'invalid_assignee', `pick one of: ${list}`);
}

async function findCard(prisma: PrismaClient, cardId: string): Promise<Card> {
  const card = await prisma.card.findUnique({ where: { id: cardId } });
  if (!card)
    throw httpError(404, 'not_found', 'card does not exist or was deleted; reload GET /boards/:id/state');
  return card;
}

export async function getCard(prisma: PrismaClient, cardId: string): Promise<Card> {
  return findCard(prisma, cardId);
}

function conflictError(): never {
  throw httpError(
    409,
    'conflict',
    'the card changed since you fetched it (last-write-wins refused) — re-fetch GET /state and re-apply your edit',
  );
}

export async function createCard(
  prisma: PrismaClient,
  boardId: string,
  input: CardInput,
): Promise<{ card: Card; existed: boolean }> {
  const clientRef = input.client_ref && input.client_ref.length > 0 ? input.client_ref : null;
  if (clientRef) {
    const existing = await prisma.card.findFirst({ where: { board_id: boardId, client_ref: clientRef } });
    if (existing) return { card: existing, existed: true };
  }

  const count = await prisma.card.count({ where: { board_id: boardId } });
  if (count >= CAPS.cards) {
    throw httpError(409, 'cap_reached', `a board can hold at most ${CAPS.cards} cards; delete one first`);
  }
  const column = await resolveColumn(prisma, boardId, input.column);
  await assertAssignee(prisma, boardId, input.assignee);
  const position = await insertPosition(prisma, column.id, undefined);

  try {
    const card = await prisma.card.create({
      data: {
        board_id: boardId,
        column_id: column.id,
        title: input.title,
        description: input.description ?? null,
        assignee: input.assignee ?? null,
        tags: input.tags ?? [],
        due_at: dueDate(input.due_at) ?? null,
        done: input.done ?? false,
        position,
        client_ref: clientRef,
      },
    });
    return { card, existed: false };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002' && clientRef) {
      const existing = await prisma.card.findFirst({ where: { board_id: boardId, client_ref: clientRef } });
      if (existing) return { card: existing, existed: true };
    }
    throw err;
  }
}

export async function listCards(
  prisma: PrismaClient,
  boardId: string,
  filters: { assignee?: string; tag?: string; column?: string },
): Promise<Card[]> {
  const columnId = filters.column ? (await resolveColumn(prisma, boardId, filters.column)).id : undefined;
  return prisma.card.findMany({
    where: {
      board_id: boardId,
      ...(filters.assignee !== undefined ? { assignee: filters.assignee } : {}),
      ...(filters.tag !== undefined ? { tags: { has: filters.tag } } : {}),
      ...(columnId ? { column_id: columnId } : {}),
    },
    orderBy: [{ column_id: 'asc' }, { position: 'asc' }],
  });
}

export async function updateCard(
  prisma: PrismaClient,
  card: Card,
  input: {
    title?: string;
    description?: string | null;
    assignee?: string | null;
    tags?: string[];
    due_at?: string | null;
    done?: boolean;
    expected_updated_at?: string;
  },
): Promise<Card> {
  await assertAssignee(prisma, card.board_id, input.assignee);
  const data: Prisma.CardUpdateInput = {};
  if (input.title !== undefined) data.title = input.title;
  if (input.description !== undefined) data.description = input.description;
  if (input.assignee !== undefined) data.assignee = input.assignee;
  if (input.tags !== undefined) data.tags = input.tags;
  if (input.due_at !== undefined) data.due_at = dueDate(input.due_at);
  if (input.done !== undefined) data.done = input.done;

  if (input.expected_updated_at === undefined) {
    return prisma.card.update({ where: { id: card.id }, data });
  }
  const expectedAt = new Date(input.expected_updated_at);
  if (Number.isNaN(expectedAt.getTime())) conflictError();
  return prisma.$transaction(async (tx) => {
    const result = await tx.card.updateMany({
      where: { id: card.id, updated_at: expectedAt },
      data,
    });
    if (result.count === 0) conflictError();
    return tx.card.findUniqueOrThrow({ where: { id: card.id } });
  });
}

export async function moveCard(
  prisma: PrismaClient,
  card: Card,
  input: { column: string; before?: string | null; after?: string | null },
): Promise<{ card: Card; changed: boolean }> {
  const target = await resolveColumn(prisma, card.board_id, input.column);

  // Round-3: an explicit drop point. The rank is computed between the two
  // neighbours the client saw, so a concurrent insert elsewhere in the column
  // does not shift the result — the write depends on those ids, not on indexes.
  if (input.before !== undefined || input.after !== undefined) {
    const position = await insertBetween(
      prisma,
      target.id,
      input.before ?? null,
      input.after ?? null,
      card.id,
    );
    if (target.id === card.column_id && position === card.position) return { card, changed: false };
    const moved = await prisma.card.update({
      where: { id: card.id },
      data: { column_id: target.id, position },
    });
    return { card: moved, changed: true };
  }

  if (target.id === card.column_id) {
    const last = await prisma.card.findFirst({
      where: { column_id: card.column_id, id: { not: card.id } },
      orderBy: { position: 'desc' },
      select: { position: true },
    });
    if (!last || last.position < card.position) return { card, changed: false };
  }

  const position = await insertPosition(prisma, target.id, undefined, card.id);
  if (target.id === card.column_id && position === card.position) return { card, changed: false };

  const moved = await prisma.card.update({
    where: { id: card.id },
    data: { column_id: target.id, position },
  });
  return { card: moved, changed: true };
}

export async function deleteCard(prisma: PrismaClient, cardId: string): Promise<void> {
  await prisma.card.delete({ where: { id: cardId } });
}

export interface BulkCardInput {
  title: string;
  description?: string | null;
  assignee?: string | null;
  tags?: string[];
  due_at?: string | null;
  done?: boolean;
}

/**
 * Quick fill (REST lines) and bulk_create_cards (MCP rich items) share this ONE
 * path so caps, assignee validation, ordering and position math never diverge.
 */
export async function bulkCreateCards(
  prisma: PrismaClient,
  boardId: string,
  columnRef: string,
  entries: (string | BulkCardInput)[],
): Promise<Card[]> {
  const items = entries.map((entry) => (typeof entry === 'string' ? { title: entry } : entry));
  const count = await prisma.card.count({ where: { board_id: boardId } });
  if (count + items.length > CAPS.cards) {
    throw httpError(
      409,
      'cap_reached',
      `a board can hold at most ${CAPS.cards} cards; shorten the quick-fill list`,
    );
  }
  const column = await resolveColumn(prisma, boardId, columnRef);
  const rows = items.map((item) => ({
    title: item.title,
    description: item.description ?? null,
    assignee: item.assignee ?? null,
    tags: Array.from(new Set(item.tags ?? [])),
    due_at: dueDate(item.due_at) ?? null,
    done: item.done ?? false,
  }));
  for (const assignee of new Set(
    rows.map((row) => row.assignee).filter((name): name is string => name !== null),
  )) {
    await assertAssignee(prisma, boardId, assignee);
  }

  return prisma.$transaction(async (tx) => {
    const cards = ordered(
      await tx.card.findMany({ where: { column_id: column.id }, select: { id: true, position: true } }),
    );
    let last = cards.at(-1)?.position ?? 0;
    if (last + items.length * RANK_STEP > 2147483647) {
      const fresh = renumberPositions(cards.length + items.length);
      let cursor = 0;
      for (const card of cards) {
        await tx.card.update({ where: { id: card.id }, data: { position: fresh[cursor++] } });
      }
      last = fresh[cards.length - 1] ?? 0;
    }
    const created: Card[] = [];
    for (let i = 0; i < rows.length; i++) {
      last += RANK_STEP;
      created.push(
        await tx.card.create({
          data: { board_id: boardId, column_id: column.id, ...rows[i], position: last },
        }),
      );
    }
    return created;
  });
}
