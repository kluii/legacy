/** Comment tools: list_comments, add_comment. */
import { z } from 'zod/v4';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { commentView } from '../../lib/serialize.js';
import { bus } from '../../realtime/bus.js';
import { agentAuthor, createComment, listComments } from '../../services/comments.js';
import { assertWritable, guarded, resolveBoard, type McpContext } from '../context.js';
import { cardOnBoard } from './cards.js';

export function registerCommentTools(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    'list_comments',
    {
      description:
        "List a card's comments (ro), ordered created_at asc then id asc. Each comment has {id, body, author_type, author_label, created_at}.",
      inputSchema: {
        board: z.string().describe('board name or id'),
        card_id: z.string().uuid(),
      },
    },
    ({ board, card_id }) =>
      guarded(async () => {
        const access = await resolveBoard(ctx, board);
        const card = await cardOnBoard(ctx, card_id, access.board.id);
        const comments = await listComments(ctx.prisma, card.id);
        return comments.map(commentView);
      }),
  );

  server.registerTool(
    'add_comment',
    {
      description:
        "Add a comment to a card (rw). Always recorded as author_type 'agent'; author_label defaults to the key owner's username (override optional, ≤64 chars). A card holds at most 100 comments.",
      inputSchema: {
        board: z.string().describe('board name or id'),
        card_id: z.string().uuid(),
        body: z.string().min(1).max(2000),
        author_label: z.string().min(1).max(64).optional(),
      },
    },
    ({ board, card_id, body, author_label }) =>
      guarded(async () => {
        const access = await resolveBoard(ctx, board);
        assertWritable(access);
        const card = await cardOnBoard(ctx, card_id, access.board.id);
        const author = await agentAuthor(ctx.prisma, ctx.userId, author_label);
        const comment = await createComment(ctx.prisma, card, body, author);
        await bus.publish(
          access.board.id,
          'comment.created',
          {
            card_id: card.id,
            comment: commentView(comment),
          },
          true,
          ctx.actor,
        );
        return commentView(comment);
      }),
  );
}
