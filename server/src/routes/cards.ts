import type { FastifyInstance } from 'fastify';
import { z } from 'zod/v4';
import {
  boardIdParamsSchema,
  bulkCardBodySchema,
  cardIdParamsSchema,
  createCardBodySchema,
  listCardsQuerySchema,
  moveCardBodySchema,
  patchCardBodySchema,
} from '../contracts/content.js';
import { httpError } from '../lib/errors.js';
import { cardView } from '../lib/serialize.js';
import { schemaFor } from './schema.js';
import {
  bulkCreateCards,
  createCard,
  deleteCard,
  getCard,
  listCards,
  moveCard,
  updateCard,
} from '../services/cards/index.js';
import { boardAccess } from './columns.js';
import { bus } from '../realtime/bus.js';
import { credentialActor } from '../plugins/auth.js';

async function cardAndAccess(
  app: FastifyInstance,
  req: Parameters<typeof boardAccess>[1],
  cardId: string,
  write: boolean,
) {
  const card = await getCard(app.prisma, cardId);
  await boardAccess(app, req, card.board_id, 'rw', write);
  return card;
}

export function registerCardRoutes(app: FastifyInstance): void {
  app.post(
    '/api/v1/boards/:id/cards',
    { schema: schemaFor('POST', '/api/v1/boards/:id/cards') },
    async (req, reply) => {
      const { id } = req.params as z.infer<typeof boardIdParamsSchema>;
      await boardAccess(app, req, id, 'rw', true);
      const body = req.body as z.infer<typeof createCardBodySchema>;
      if (Object.prototype.hasOwnProperty.call(body, 'position')) {
        throw httpError(
          400,
          'bad_request',
          'position field removed (round-1): cards always append to the end',
        );
      }
      const { card, existed } = await createCard(app.prisma, id, body);
      if (!existed)
        await bus.publish(id, 'card.created', { card: cardView(card) }, true, credentialActor(req));
      return reply.code(existed ? 200 : 201).send(cardView(card));
    },
  );

  app.get(
    '/api/v1/boards/:id/cards',
    {
      schema: {
        params: boardIdParamsSchema,
        querystring: listCardsQuerySchema,
        tags: ['content'],
        summary: 'Filtered card list',
      },
    },
    async (req) => {
      const { id } = req.params as z.infer<typeof boardIdParamsSchema>;
      await boardAccess(app, req, id, 'ro');
      const query = req.query as z.infer<typeof listCardsQuerySchema>;
      const cards = await listCards(app.prisma, id, query);
      return cards.map(cardView);
    },
  );

  app.post(
    '/api/v1/boards/:id/cards/bulk',
    { schema: schemaFor('POST', '/api/v1/boards/:id/cards/bulk') },
    async (req, reply) => {
      const { id } = req.params as z.infer<typeof boardIdParamsSchema>;
      await boardAccess(app, req, id, 'rw', true);
      const body = req.body as z.infer<typeof bulkCardBodySchema>;
      const lines = body.lines.map((line) => line.trim()).filter((line) => line.length > 0);
      if (lines.length === 0) {
        throw httpError(400, 'bad_request', 'quick fill needs at least one non-empty line');
      }
      const cards = await bulkCreateCards(app.prisma, id, body.column, lines);
      for (const card of cards)
        await bus.publish(id, 'card.created', { card: cardView(card) }, true, credentialActor(req));
      return reply.code(201).send({ cards: cards.map(cardView) });
    },
  );

  app.patch(
    '/api/v1/cards/:card_id',
    { schema: schemaFor('PATCH', '/api/v1/cards/:card_id') },
    async (req) => {
      const { card_id } = req.params as z.infer<typeof cardIdParamsSchema>;
      const card = await cardAndAccess(app, req, card_id, true);
      const body = req.body as z.infer<typeof patchCardBodySchema>;
      const updated = await updateCard(app.prisma, card, body);
      await bus.publish(
        card.board_id,
        'card.updated',
        { card: cardView(updated) },
        true,
        credentialActor(req),
      );
      return cardView(updated);
    },
  );

  app.post(
    '/api/v1/cards/:card_id/move',
    { schema: schemaFor('POST', '/api/v1/cards/:card_id/move') },
    async (req) => {
      const { card_id } = req.params as z.infer<typeof cardIdParamsSchema>;
      const card = await cardAndAccess(app, req, card_id, true);
      const body = req.body as z.infer<typeof moveCardBodySchema>;
      const moved = await moveCard(app.prisma, card, body);
      if (moved.changed)
        await bus.publish(
          card.board_id,
          'card.moved',
          { card: cardView(moved.card) },
          true,
          credentialActor(req),
        );
      return cardView(moved.card);
    },
  );

  app.delete(
    '/api/v1/cards/:card_id',
    { schema: schemaFor('DELETE', '/api/v1/cards/:card_id') },
    async (req) => {
      const { card_id } = req.params as z.infer<typeof cardIdParamsSchema>;
      const card = await cardAndAccess(app, req, card_id, true);
      await deleteCard(app.prisma, card.id);
      await bus.publish(card.board_id, 'card.deleted', { id: card.id }, true, credentialActor(req));
      return { deleted: true, id: card.id };
    },
  );
}
