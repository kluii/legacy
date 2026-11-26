/**
 * Shared pieces of board imports: the prepared-board model both importers build,
 * the capped loss log, untrusted-JSON coercion helpers, and the single
 * persistence transaction. Import-specific logic lives in klui.ts / trello.ts.
 */
import { randomUUID } from 'node:crypto';
import { Prisma, type Board, type Column, type MemberName, type PrismaClient } from '@prisma/client';
import type { z } from 'zod/v4';
import { exportJsonSchema } from '../../contracts/exports.js';
import { httpError } from '../../lib/errors.js';
import { boardDetailView } from '../../lib/serialize.js';
import { shareUrl } from '../../lib/share-url.js';
import { scheduleArchive } from '../boards.js';
import { deriveShareToken, hashSecret } from '../secrets.js';

export type KluiExport = z.infer<typeof exportJsonSchema>;

export interface ImportLoss {
  item: string;
  reason: string;
}

export interface ImportCounts {
  columns: number;
  cards: number;
  members: number;
  comments: number;
}

export interface ImportResult {
  board: ReturnType<typeof boardDetailView>;
  losses: ImportLoss[];
  imported: ImportCounts;
}

export interface PreparedColumn {
  sourceId: string;
  name: string;
  position: number;
}

export interface PreparedMember {
  name: string;
  position: number;
}

export interface PreparedCard {
  sourceId: string;
  columnSourceId: string;
  title: string;
  description: string | null;
  assignee: string | null;
  tags: string[];
  due_at: Date | null;
  done: boolean;
  position: number;
  created_at?: Date;
  updated_at?: Date;
}

export interface PreparedComment {
  cardSourceId: string;
  body: string;
  author_type: 'human' | 'agent';
  author_label: string;
  created_at: Date;
}

export interface PreparedBoard {
  name: string;
  columns: PreparedColumn[];
  members: PreparedMember[];
  cards: PreparedCard[];
  comments: PreparedComment[];
  tagColors: Record<string, string>;
}

/** Unsupported Trello features: itemized, capped at 500 entries per kind. */
export class LossLog {
  readonly list: ImportLoss[] = [];
  private readonly unsupported = new Map<string, { reason: string; shown: number; total: number }>();

  add(item: string, reason: string): void {
    this.list.push({ item, reason });
  }

  addUnsupported(kind: string, item: string, reason: string): void {
    let row = this.unsupported.get(kind);
    if (!row) {
      row = { reason, shown: 0, total: 0 };
      this.unsupported.set(kind, row);
    }
    row.total += 1;
    if (row.shown < 500) {
      row.shown += 1;
      this.list.push({ item, reason });
    }
  }

  finish(): ImportLoss[] {
    for (const row of this.unsupported.values()) {
      if (row.total > row.shown) {
        this.list.push({
          item: `+${row.total - row.shown} more losses of the same kind`,
          reason: row.reason,
        });
      }
    }
    return this.list;
  }
}

export type BoardWithChildren = Board & { columns: Column[]; memberNames: MemberName[] };

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

export function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function utcDate(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function dueMidnight(value: unknown): Date | null {
  const parsed = utcDate(value);
  if (!parsed) return null;
  return new Date(`${parsed.toISOString().slice(0, 10)}T00:00:00.000Z`);
}

export function shortName(value: string, max: number): { value: string; truncated: boolean } {
  return value.length <= max ? { value, truncated: false } : { value: value.slice(0, max), truncated: true };
}

export async function persistPreparedBoard(
  prisma: PrismaClient,
  ownerId: string,
  prepared: PreparedBoard,
  archiveAfterDays: number | null | undefined,
  base: string,
): Promise<ImportResult> {
  const boardId = randomUUID();
  const schedule =
    archiveAfterDays == null
      ? { archive_after_days: null, archive_at: null }
      : scheduleArchive(new Date(), { archive_after_days: archiveAfterDays });

  const cardIds = new Map<string, string>();
  const cardRows: Prisma.CardCreateManyInput[] = prepared.cards.map((card) => {
    const id = randomUUID();
    cardIds.set(card.sourceId, id);
    return {
      id,
      board_id: boardId,
      column_id: card.columnSourceId,
      title: card.title,
      description: card.description,
      assignee: card.assignee,
      tags: card.tags,
      due_at: card.due_at,
      done: card.done,
      position: card.position,
      ...(card.created_at ? { created_at: card.created_at } : {}),
      ...(card.updated_at ? { updated_at: card.updated_at } : {}),
    };
  });

  const commentRows: Prisma.CommentCreateManyInput[] = [];
  for (const comment of prepared.comments) {
    const cardId = cardIds.get(comment.cardSourceId);
    if (!cardId) continue;
    commentRows.push({
      card_id: cardId,
      body: comment.body,
      author_type: comment.author_type,
      author_label: comment.author_label,
      author_user_id: null,
      created_at: comment.created_at,
    });
  }

  await prisma.$transaction(async (tx) => {
    await tx.board.create({
      data: {
        id: boardId,
        name: prepared.name,
        owner_id: ownerId,
        archive_after_days: schedule.archive_after_days,
        archive_at: schedule.archive_at,
        share_token_hash: hashSecret(deriveShareToken(boardId, 1)),
        share_version: 1,
        tag_colors: prepared.tagColors as Prisma.InputJsonValue,
        ...(prepared.columns.length > 0
          ? {
              columns: {
                create: prepared.columns.map((column) => ({
                  id: column.sourceId,
                  name: column.name,
                  position: column.position,
                })),
              },
            }
          : {}),
        ...(prepared.members.length > 0
          ? {
              memberNames: {
                create: prepared.members.map((member) => ({ name: member.name, position: member.position })),
              },
            }
          : {}),
      },
    });
    if (cardRows.length > 0) await tx.card.createMany({ data: cardRows });
    if (commentRows.length > 0) await tx.comment.createMany({ data: commentRows });
  });

  const board = await prisma.board.findUnique({
    where: { id: boardId },
    include: { columns: { orderBy: { position: 'asc' } }, memberNames: { orderBy: { position: 'asc' } } },
  });
  if (!board) throw httpError(500, 'internal_error', 'the imported board could not be read back; retry');

  return {
    board: boardDetailView(board as BoardWithChildren, shareUrl(board.id, board.share_version, base)),
    imported: {
      columns: prepared.columns.length,
      cards: prepared.cards.length,
      members: prepared.members.length,
      comments: commentRows.length,
    },
    losses: [],
  };
}

export function cleanTags(rawTags: string[], losses: LossLog, title: string): string[] {
  const tags: string[] = [];
  let overflow = false;
  for (const raw of rawTags) {
    const tag = raw.trim();
    if (tag.length === 0 || tags.includes(tag)) continue;
    if (tag.length > 32) {
      losses.add(
        `tag "${shortName(tag, 32).value}" on card "${title}"`,
        'tag names are capped at 32 characters — tag dropped',
      );
      continue;
    }
    if (tags.length >= 8) {
      overflow = true;
      continue;
    }
    tags.push(tag);
  }
  if (overflow) {
    losses.add(`extra tags on card "${title}"`, 'a card holds at most 8 tags — extra tags dropped');
  }
  return tags;
}
