import type { Column, PrismaClient } from '@prisma/client';
import { httpError } from '../lib/errors.js';
import { positionBetween, renumberPositions } from '../lib/rank.js';
import { CAPS } from './boards.js';

const RANK_STEP = 1024;

function sortColumns(columns: Column[]): Column[] {
  return [...columns].sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
}

function neighbours(items: { id: string; position: number }[], index: number, excludeId?: string) {
  const list = items.filter((i) => i.id !== excludeId).sort((a, b) => a.position - b.position);
  const clamped = Math.max(0, Math.min(index, list.length));
  return {
    list,
    index: clamped,
    before: list[clamped - 1]?.position ?? null,
    after: list[clamped]?.position ?? null,
  };
}

export async function createColumn(
  prisma: PrismaClient,
  boardId: string,
  input: { name: string; position?: number },
): Promise<Column> {
  const existing = await prisma.column.findMany({
    where: { board_id: boardId },
    orderBy: { position: 'asc' },
  });
  if (existing.length >= CAPS.columns) {
    throw httpError(409, 'cap_reached', `a board can hold at most ${CAPS.columns} columns; delete one first`);
  }
  const duplicate = await prisma.column.findUnique({
    where: { board_id_name: { board_id: boardId, name: input.name } },
  });
  if (duplicate) throw httpError(409, 'conflict', 'column names must be unique on a board');

  const n = neighbours(existing, input.position ?? existing.length);
  let position = positionBetween(n.before, n.after);
  if (position === null) {
    position = await renumberForInsert(prisma, existing, n.index);
  }
  return prisma.column.create({ data: { board_id: boardId, name: input.name, position } });
}

export async function updateColumn(
  prisma: PrismaClient,
  board: string,
  columnId: string,
  input: { name?: string; position?: number },
): Promise<Column> {
  const existing = await prisma.column.findUnique({ where: { id: columnId } });
  if (!existing || existing.board_id !== board) {
    throw httpError(404, 'not_found', 'column does not exist on this board; reload GET /boards/:id/state');
  }
  if (input.name !== undefined && input.name !== existing.name) {
    const duplicate = await prisma.column.findUnique({
      where: { board_id_name: { board_id: board, name: input.name } },
    });
    if (duplicate) throw httpError(409, 'conflict', 'column names must be unique on a board');
  }

  if (input.position === undefined) {
    return prisma.column.update({ where: { id: columnId }, data: { name: input.name ?? existing.name } });
  }

  return prisma.$transaction(async (tx) => {
    const columns = sortColumns(await tx.column.findMany({ where: { board_id: board } }));
    const index = input.position as number;
    const n = neighbours(columns, index, columnId);
    let position = positionBetween(n.before, n.after);
    if (position === null) {
      const fresh = renumberPositions(n.list.length + 1).map((p) => p + RANK_STEP);
      let cursor = 0;
      for (const column of n.list) {
        await tx.column.update({ where: { id: column.id }, data: { position: fresh[cursor++] } });
      }
      const before = n.index > 0 ? fresh[n.index - 1] : null;
      const after = n.index < n.list.length ? fresh[n.index] : null;
      position = positionBetween(before, after);
      if (position === null)
        throw httpError(500, 'internal_error', 'could not compute a column position; retry');
    }
    return tx.column.update({
      where: { id: columnId },
      data: { name: input.name ?? existing.name, position },
    });
  });
}

export async function deleteColumn(prisma: PrismaClient, boardId: string, columnId: string): Promise<void> {
  const existing = await prisma.column.findUnique({ where: { id: columnId } });
  if (!existing || existing.board_id !== boardId) {
    throw httpError(404, 'not_found', 'column does not exist on this board; reload GET /boards/:id/state');
  }
  const count = await prisma.column.count({ where: { board_id: boardId } });
  if (count <= 1) {
    throw httpError(
      409,
      'conflict',
      'a board needs at least one column; create another column before deleting this one',
    );
  }
  await prisma.column.delete({ where: { id: columnId } });
}

async function renumberForInsert(prisma: PrismaClient, columns: Column[], index: number): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const fresh = renumberPositions(columns.length + 1).map((p) => p + RANK_STEP);
    let cursor = 0;
    for (const column of columns) {
      await tx.column.update({ where: { id: column.id }, data: { position: fresh[cursor++] } });
    }
    const before = index > 0 ? fresh[index - 1] : null;
    const after = index < columns.length ? fresh[index] : null;
    const position = positionBetween(before, after);
    if (position === null)
      throw httpError(500, 'internal_error', 'could not compute a column position; retry');
    return position;
  });
}

export const COLUMN_RANK_STEP = RANK_STEP;
