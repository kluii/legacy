import type { FastifyInstance } from 'fastify';
import { z } from 'zod/v4';
import { cardIdParamsSchema, commentIdParamsSchema, createCommentBodySchema } from '../contracts/content.js';
import { httpError } from '../lib/errors.js';
import { commentView } from '../lib/serialize.js';
import { bus } from '../realtime/bus.js';
import { credentialActor } from '../plugins/auth.js';
import { getCard } from '../services/cards/index.js';
import {
  commentAuthor,
  createComment,
  deleteComment,
  findComment,
  listComments,
} from '../services/comments.js';
import { boardAccess } from './columns.js';
import { schemaFor } from './schema.js';

export function registerCommentRoutes(app: FastifyInstance): void {
  app.get(
    '/api/v1/cards/:card_id/comments',
    { schema: schemaFor('GET', '/api/v1/cards/:card_id/comments') },
    async (req) => {
      const { card_id } = req.params as z.infer<typeof cardIdParamsSchema>;
      const card = await getCard(app.prisma, card_id);
      await boardAccess(app, req, card.board_id, 'ro');
      const comments = await listComments(app.prisma, card.id);
      return comments.map(commentView);
    },
  );

  app.post(
    '/api/v1/cards/:card_id/comments',
    { schema: schemaFor('POST', '/api/v1/cards/:card_id/comments') },
    async (req, reply) => {
      const { card_id } = req.params as z.infer<typeof cardIdParamsSchema>;
      const card = await getCard(app.prisma, card_id);
      await boardAccess(app, req, card.board_id, 'rw', true);
      const body = req.body as z.infer<typeof createCommentBodySchema>;
      const author = await commentAuthor(app.prisma, req.credential!, body.author_label);
      const comment = await createComment(app.prisma, card, body.body, author);
      await bus.publish(
        card.board_id,
        'comment.created',
        {
          card_id: card.id,
          comment: commentView(comment),
        },
        true,
        credentialActor(req),
      );
      return reply.code(201).send(commentView(comment));
    },
  );

  app.delete(
    '/api/v1/comments/:comment_id',
    { schema: schemaFor('DELETE', '/api/v1/comments/:comment_id') },
    async (req) => {
      const { comment_id } = req.params as z.infer<typeof commentIdParamsSchema>;
      const comment = await findComment(app.prisma, comment_id);
      const access = await boardAccess(app, req, comment.card.board_id, 'rw', true);
      if (access.level !== 'creator' && comment.author_user_id !== access.userId) {
        throw httpError(
          403,
          'forbidden',
          'only the comment author or the board creator can delete this comment',
        );
      }
      await deleteComment(app.prisma, comment.id);
      await bus.publish(
        comment.card.board_id,
        'comment.deleted',
        {
          card_id: comment.card_id,
          comment_id: comment.id,
        },
        true,
        credentialActor(req),
      );
      return { deleted: true, id: comment.id };
    },
  );
}
