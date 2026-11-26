import type { Card, Comment, PrismaClient } from '@prisma/client';
import type { Credential } from '../plugins/auth.js';
import { httpError } from '../lib/errors.js';

export const COMMENT_CAP = 100;
const CAP_HINT = `a card holds at most ${COMMENT_CAP} comments; delete old ones to make room`;

export interface CommentAuthor {
  author_type: 'human' | 'agent';
  author_label: string;
  author_user_id: string | null;
}

async function usernameFor(prisma: PrismaClient, userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { username: true } });
  return user?.username ?? null;
}

/** human for sessions/share links, agent for account keys. Never from client input.
 * A board key (round-4) writes as "agent" with a "board-key" label — it never
 * carries an account identity. */
export async function commentAuthor(
  prisma: PrismaClient,
  credential: Credential,
  labelOverride?: string,
): Promise<CommentAuthor> {
  if (credential.kind === 'boardKey') {
    return {
      author_type: 'agent',
      author_label: labelOverride ?? 'board-key',
      author_user_id: null,
    };
  }
  const userId = credential.user?.id ?? null;
  let label = labelOverride;
  if (!label) {
    const username = userId ? (credential.user?.username ?? (await usernameFor(prisma, userId))) : null;
    label = username ?? 'anonymous';
  }
  return {
    author_type: credential.kind === 'key' ? 'agent' : 'human',
    author_label: label,
    author_user_id: userId,
  };
}

/** MCP callers always write as an agent, labeled with the key owner's username by default. */
export async function agentAuthor(
  prisma: PrismaClient,
  userId: string,
  labelOverride?: string,
): Promise<CommentAuthor> {
  const label = labelOverride ?? (await usernameFor(prisma, userId)) ?? 'anonymous';
  return { author_type: 'agent', author_label: label, author_user_id: userId };
}

export async function listComments(prisma: PrismaClient, cardId: string): Promise<Comment[]> {
  return prisma.comment.findMany({
    where: { card_id: cardId },
    orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
  });
}

export async function createComment(
  prisma: PrismaClient,
  card: Card,
  body: string,
  author: CommentAuthor,
): Promise<Comment> {
  const count = await prisma.comment.count({ where: { card_id: card.id } });
  if (count >= COMMENT_CAP) throw httpError(409, 'conflict', CAP_HINT);
  return prisma.comment.create({
    data: {
      card_id: card.id,
      body,
      author_type: author.author_type,
      author_label: author.author_label,
      author_user_id: author.author_user_id,
    },
  });
}

export async function findComment(
  prisma: PrismaClient,
  commentId: string,
): Promise<Comment & { card: Card }> {
  const comment = await prisma.comment.findUnique({ where: { id: commentId }, include: { card: true } });
  if (!comment)
    throw httpError(404, 'not_found', "comment does not exist or was deleted; reload the card's comments");
  return comment;
}

export async function deleteComment(prisma: PrismaClient, commentId: string): Promise<void> {
  await prisma.comment.delete({ where: { id: commentId } });
}
