/**
 * Klui round-trip restore (round-5): restore exactly what export.json carries,
 * as a NEW board. Caps and ownership stay identical to the Trello path via the
 * shared persistence helper.
 */
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { CAPS } from '../boards.js';
import {
  cleanTags,
  LossLog,
  persistPreparedBoard,
  type ImportResult,
  type KluiExport,
  type PreparedBoard,
  type PreparedCard,
  type PreparedColumn,
  type PreparedComment,
  type PreparedMember,
} from './shared.js';

/** Klui round-trip: restore exactly what export.json carries, as a NEW board. */
export async function importKluiBoard(
  prisma: PrismaClient,
  ownerId: string,
  input: { data: KluiExport; board_name?: string; archive_after_days?: number | null },
  base: string,
): Promise<ImportResult> {
  const data = input.data;
  const losses = new LossLog();

  const tagColors: Record<string, string> = {};
  for (const tag of data.tag_colors) tagColors[tag.name] = tag.color;

  const columns: PreparedColumn[] = [];
  const columnBySource = new Map<string, PreparedColumn>();
  const columnNames = new Set<string>();
  for (const column of data.columns) {
    if (columns.length >= CAPS.columns) {
      losses.add(
        `column "${column.name}"`,
        `a board can hold at most ${CAPS.columns} columns — column not imported`,
      );
      continue;
    }
    if (columnNames.has(column.name)) {
      losses.add(`column "${column.name}"`, 'column names must be unique — duplicate column not imported');
      continue;
    }
    const prepared: PreparedColumn = { sourceId: randomUUID(), name: column.name, position: column.position };
    columns.push(prepared);
    columnBySource.set(column.id, prepared);
    columnNames.add(column.name);
  }

  const members: PreparedMember[] = [];
  const memberNames = new Set<string>();
  let nextMemberPosition = 0;
  for (const member of data.member_names) {
    if (members.length >= CAPS.members) {
      losses.add(
        `member "${member.name}"`,
        `a board can hold at most ${CAPS.members} member names — member not imported`,
      );
      continue;
    }
    if (memberNames.has(member.name)) continue;
    members.push({ name: member.name, position: member.position });
    memberNames.add(member.name);
    nextMemberPosition = Math.max(nextMemberPosition, member.position + 1);
  }

  const cards: PreparedCard[] = [];
  const cardIds = new Set<string>();
  let droppedCards = 0;
  for (const card of data.cards) {
    const column = columnBySource.get(card.column_id);
    if (!column) {
      losses.add(`card "${card.title}"`, 'its column is missing from the export — card not imported');
      continue;
    }
    if (cardIds.has(card.id)) {
      losses.add(`card "${card.title}"`, 'duplicate card id in the export — card not imported');
      continue;
    }
    if (cards.length >= CAPS.cards) {
      droppedCards += 1;
      continue;
    }

    let assignee = card.assignee;
    if (assignee && !memberNames.has(assignee)) {
      if (members.length < CAPS.members) {
        members.push({ name: assignee, position: nextMemberPosition });
        memberNames.add(assignee);
        nextMemberPosition += 1;
      } else {
        losses.add(
          `assignee "${assignee}" on card "${card.title}"`,
          'member list is full — assignment dropped',
        );
        assignee = null;
      }
    }

    cardIds.add(card.id);
    cards.push({
      sourceId: card.id,
      columnSourceId: column.sourceId,
      title: card.title,
      description: card.description,
      assignee,
      tags: cleanTags(card.tags, losses, card.title),
      due_at: card.due_at ? new Date(card.due_at) : null,
      done: card.done === true,
      position: card.position,
      created_at: new Date(card.created_at),
      updated_at: new Date(card.updated_at),
    });
  }
  if (droppedCards > 0) {
    losses.add(
      `${droppedCards} cards`,
      `a board can hold at most ${CAPS.cards} cards — extra cards not imported`,
    );
  }

  const comments: PreparedComment[] = [];
  const perCard = new Map<string, number>();
  let droppedComments = 0;
  for (const comment of data.comments) {
    if (!cardIds.has(comment.card_id)) {
      losses.add(`comment on card ${comment.card_id}`, 'its card was not imported — comment not imported');
      continue;
    }
    const count = perCard.get(comment.card_id) ?? 0;
    if (count >= 100) {
      droppedComments += 1;
      continue;
    }
    perCard.set(comment.card_id, count + 1);
    comments.push({
      cardSourceId: comment.card_id,
      body: comment.body,
      author_type: comment.author_type,
      author_label: comment.author_label,
      created_at: new Date(comment.created_at),
    });
  }
  if (droppedComments > 0) {
    losses.add(
      `${droppedComments} comments`,
      'a card holds at most 100 comments — extra comments not imported',
    );
  }

  const prepared: PreparedBoard = {
    name: input.board_name ?? data.name,
    columns,
    members,
    cards,
    comments,
    tagColors,
  };
  const result = await persistPreparedBoard(prisma, ownerId, prepared, input.archive_after_days, base);
  return { ...result, losses: losses.finish() };
}
