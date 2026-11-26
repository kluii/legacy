import type { FastifyInstance } from 'fastify';
import type { DigestPref, User } from '@prisma/client';
import { z } from 'zod/v4';
import { patchDigestBodySchema } from '../contracts/me.js';
import { collectDigest } from '../services/digest/index.js';
import { deliverDigest, smtpConfigured } from '../services/digest/index.js';
import { validateWebhookUrl } from '../services/webhooks.js';
import { accountUser } from './me.js';
import { schemaFor } from './schema.js';

const PATH = '/api/v1/me/digest';

function digestView(row: DigestPref | null) {
  return {
    enabled: row?.enabled ?? false,
    hour: row?.hour ?? 8,
    webhook_url: row?.webhook_url ?? null,
    email_ready: smtpConfigured(),
    last_digest_at: row?.last_digest_at ? row.last_digest_at.toISOString() : null,
  };
}

export function registerDigestRoutes(app: FastifyInstance): void {
  app.get(PATH, { schema: schemaFor('GET', PATH) }, async (req) => {
    const user = await accountUser(req, app.prisma);
    return digestView(await app.prisma.digestPref.findUnique({ where: { user_id: user.id } }));
  });

  app.patch(PATH, { schema: schemaFor('PATCH', PATH) }, async (req) => {
    const user = await accountUser(req, app.prisma);
    const body = req.body as z.infer<typeof patchDigestBodySchema>;
    const webhookUrl =
      body.webhook_url === undefined || body.webhook_url === null
        ? body.webhook_url
        : validateWebhookUrl(body.webhook_url);

    const row = await app.prisma.digestPref.upsert({
      where: { user_id: user.id },
      create: {
        user_id: user.id,
        enabled: body.enabled ?? false,
        hour: body.hour ?? 8,
        webhook_url: webhookUrl ?? null,
      },
      update: {
        ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
        ...(body.hour !== undefined ? { hour: body.hour } : {}),
        ...(body.webhook_url !== undefined ? { webhook_url: webhookUrl ?? null } : {}),
      },
    });
    return digestView(row);
  });

  app.post(`${PATH}/test`, { schema: schemaFor('POST', `${PATH}/test`) }, async (req) => {
    const user: User = await accountUser(req, app.prisma);
    const pref = await app.prisma.digestPref.findUnique({ where: { user_id: user.id } });
    const now = new Date();
    const digest = await collectDigest(
      app.prisma,
      { id: user.id, username: user.username },
      now,
      pref?.last_digest_at ?? null,
    );
    const result = await deliverDigest({
      digest,
      user_id: user.id,
      webhook_url: pref?.webhook_url ?? null,
      email: user.email,
      log: app.log,
    });
    return { delivered: result.delivered, ...(result.errors.length > 0 ? { errors: result.errors } : {}) };
  });
}
