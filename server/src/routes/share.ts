import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod/v4';
import { membersBodySchema, shareIdParamsSchema, shareBodySchema } from '../contracts/share.js';
import { baseUrl } from '../lib/base-url.js';
import { httpError } from '../lib/errors.js';
import { schemaFor } from './schema.js';
import { shareUrl } from '../lib/share-url.js';
import { deriveShareToken, hashSecret } from '../services/secrets.js';
import { applyAccessToRequest, assertLevel, assertWritable, resolveBoardAccess } from '../services/access.js';
import { bus } from '../realtime/bus.js';
import { credentialActor } from '../plugins/auth.js';

export { shareUrl };

export async function setShare(
  prisma: PrismaClient,
  boardId: string,
  input: { mode?: 'ro' | 'rw'; regenerate?: boolean },
  base: string = baseUrl(),
): Promise<{ share_url: string; mode: 'ro' | 'rw'; share_version: number }> {
  const board = await prisma.board.findUnique({ where: { id: boardId } });
  if (!board) throw httpError(404, 'not_found', 'board does not exist for this credential');

  const version = input.regenerate ? board.share_version + 1 : board.share_version;
  const mode = input.mode ?? board.share_mode;
  const updated = await prisma.board.update({
    where: { id: boardId },
    data: {
      share_mode: mode,
      ...(input.regenerate
        ? {
            share_version: version,
            previous_share_token_hash: board.share_token_hash,
            share_token_hash: hashSecret(deriveShareToken(boardId, version)),
          }
        : {}),
    },
  });
  return {
    share_url: shareUrl(updated.id, updated.share_version, base),
    mode: updated.share_mode,
    share_version: updated.share_version,
  };
}

export function registerShareRoutes(app: FastifyInstance): void {
  app.put(
    '/api/v1/boards/:id/members',
    { schema: schemaFor('PUT', '/api/v1/boards/:id/members') },
    async (req) => {
      const { id } = req.params as z.infer<typeof shareIdParamsSchema>;
      const access = await resolveBoardAccess(app.prisma, req.credential, id);
      assertLevel(access, 'creator');
      assertWritable(access);
      applyAccessToRequest(req, access);
      const body = req.body as z.infer<typeof membersBodySchema>;
      const names = [...new Set(body.names)];
      if (names.length > 200) {
        throw httpError(409, 'cap_reached', 'a board can hold at most 200 member names');
      }
      const members = await app.prisma.$transaction(async (tx) => {
        await tx.memberName.deleteMany({ where: { board_id: id } });
        if (names.length > 0) {
          await tx.memberName.createMany({
            data: names.map((name, index) => ({ board_id: id, name, position: index })),
          });
        }
        return tx.memberName.findMany({ where: { board_id: id }, orderBy: { position: 'asc' } });
      });
      const view = { member_names: members.map((m) => ({ name: m.name, position: m.position })) };
      await bus.publish(id, 'board.updated', { member_names: view.member_names }, true, credentialActor(req));
      return view;
    },
  );

  app.put(
    '/api/v1/boards/:id/share',
    { schema: schemaFor('PUT', '/api/v1/boards/:id/share') },
    async (req) => {
      const { id } = req.params as z.infer<typeof shareIdParamsSchema>;
      const access = await resolveBoardAccess(app.prisma, req.credential, id);
      assertLevel(access, 'creator');
      assertWritable(access);
      applyAccessToRequest(req, access);
      const body = req.body as z.infer<typeof shareBodySchema>;
      const share = await setShare(app.prisma, id, body, baseUrl(req));
      await bus.publish(
        id,
        'board.updated',
        { mode: share.mode, share_version: share.share_version },
        true,
        credentialActor(req),
      );
      return share;
    },
  );
}
