import type { Comment, PrismaClient } from '@prisma/client';
import { exportedCommentView } from '../lib/serialize.js';
import type { BoardAccess } from './access.js';
import { boardState } from './state.js';

function boardComments(prisma: PrismaClient, boardId: string): Promise<Comment[]> {
  return prisma.comment.findMany({
    where: { card: { board_id: boardId } },
    orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
  });
}

export async function serializeBoardExport(prisma: PrismaClient, access: BoardAccess) {
  const [state, comments] = await Promise.all([
    boardState(prisma, access),
    boardComments(prisma, access.board.id),
  ]);
  return { ...state, comments: comments.map(exportedCommentView) };
}

/** Backwards-compatible alias: the export route and the Klui importer share ONE shape. */
export const exportJson = serializeBoardExport;

/** docs/01 §4.6: '# Project' → '## Column' → '- **tag1, tag2** Title — @[member] — due YYYY-MM-DD' + indented description, then its comments. */
export async function exportMarkdown(prisma: PrismaClient, access: BoardAccess): Promise<string> {
  const [state, comments] = await Promise.all([
    boardState(prisma, access),
    boardComments(prisma, access.board.id),
  ]);
  const byCard = new Map<string, Comment[]>();
  for (const comment of comments) {
    const list = byCard.get(comment.card_id) ?? [];
    list.push(comment);
    byCard.set(comment.card_id, list);
  }

  const lines: string[] = [`# ${state.name}`, ''];
  for (const column of state.columns) {
    lines.push(`## ${column.name}`);
    const cards = state.cards.filter((card) => card.column_id === column.id);
    for (const card of cards) {
      const tags = card.tags.length > 0 ? `**${card.tags.join(', ')}** ` : '';
      const assignee = card.assignee ? ` — @[${card.assignee}]` : '';
      const due = card.due_at ? ` — due ${card.due_at.slice(0, 10)}` : '';
      // A checked card exports as a GFM task list item, so the markdown opens
      // with the same state the board showed (round-2 done flag).
      lines.push(`- ${card.done ? '[x]' : '[ ]'} ${tags}${card.title}${assignee}${due}`);
      if (card.description) {
        for (const line of card.description.split('\n')) lines.push(`  ${line}`);
      }
      for (const comment of byCard.get(card.id) ?? []) {
        const date = comment.created_at.toISOString().slice(0, 10);
        const body = comment.body.replace(/\s*\n\s*/g, ' ').trim();
        lines.push(`> [${comment.author_label}/${comment.author_type}, ${date}] ${body}`);
      }
    }
    if (cards.length === 0) lines.push('');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}
