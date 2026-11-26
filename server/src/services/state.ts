import type { PrismaClient } from '@prisma/client';
import { cardView, columnView, memberView } from '../lib/serialize.js';
import { shareUrl } from '../lib/share-url.js';
import type { BoardAccess } from './access.js';
import { boardTagPalette } from './tags.js';

/** The ONE full-board payload shared by REST /state, MCP get_board and export.json. */
export async function boardState(prisma: PrismaClient, access: BoardAccess) {
  const id = access.board.id;
  const [columns, cards, members, tagColors] = await Promise.all([
    prisma.column.findMany({ where: { board_id: id }, orderBy: { position: 'asc' } }),
    prisma.card.findMany({ where: { board_id: id } }),
    prisma.memberName.findMany({ where: { board_id: id }, orderBy: { position: 'asc' } }),
    boardTagPalette(prisma, id),
  ]);
  const columnOrder = new Map(columns.map((c, i) => [c.id, i]));
  cards.sort(
    (a, b) =>
      (columnOrder.get(a.column_id) ?? 0) - (columnOrder.get(b.column_id) ?? 0) ||
      a.position - b.position ||
      a.id.localeCompare(b.id),
  );
  return {
    id: access.board.id,
    name: access.board.name,
    level: access.level,
    archived: access.board.archived_at !== null,
    archive_after_days: access.board.archive_after_days,
    archive_at: access.board.archive_at ? access.board.archive_at.toISOString() : null,
    archived_at: access.board.archived_at ? access.board.archived_at.toISOString() : null,
    columns: columns.map(columnView),
    cards: cards.map(cardView),
    member_names: members.map(memberView),
    tag_colors: tagColors,
    // Creator-only extras (round-3): the settings page must show the REAL
    // share state instead of guessing it client-side.
    ...(access.level === 'creator'
      ? {
          share_url: shareUrl(access.board.id, access.board.share_version),
          share_mode: access.board.share_mode,
        }
      : {}),
  };
}
