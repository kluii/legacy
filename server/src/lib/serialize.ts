import type { Board, Card, Column, Comment, MemberName, User } from '@prisma/client';

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export function userEcho(user: User) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    is_instance_admin: user.is_instance_admin,
    created_at: user.created_at.toISOString(),
  };
}

export function boardWithArchive(board: Board) {
  return {
    id: board.id,
    name: board.name,
    archive_after_days: board.archive_after_days,
    archive_at: iso(board.archive_at),
    archived_at: iso(board.archived_at),
    created_at: board.created_at.toISOString(),
  };
}

export function columnView(column: Column) {
  return { id: column.id, name: column.name, position: column.position };
}

export function memberView(member: MemberName) {
  return { name: member.name, position: member.position };
}

export function cardView(card: Card) {
  return {
    id: card.id,
    column_id: card.column_id,
    title: card.title,
    description: card.description,
    assignee: card.assignee,
    tags: card.tags,
    due_at: iso(card.due_at),
    done: card.done,
    position: card.position,
    created_at: card.created_at.toISOString(),
    updated_at: card.updated_at.toISOString(),
  };
}

export function commentView(comment: Comment) {
  return {
    id: comment.id,
    body: comment.body,
    author_type: comment.author_type,
    author_label: comment.author_label,
    created_at: comment.created_at.toISOString(),
  };
}

export function exportedCommentView(comment: Comment) {
  return { card_id: comment.card_id, ...commentView(comment) };
}

export function boardDetailView(
  board: Board & { columns: Column[]; memberNames: MemberName[] },
  shareUrl: string,
) {
  return {
    id: board.id,
    name: board.name,
    role: 'creator' as const,
    share_url: shareUrl,
    archived: board.archived_at !== null,
    archive_after_days: board.archive_after_days,
    archive_at: board.archive_at ? board.archive_at.toISOString() : null,
    created_at: board.created_at.toISOString(),
    columns: board.columns.map(columnView),
    member_names: board.memberNames.map(memberView),
  };
}
