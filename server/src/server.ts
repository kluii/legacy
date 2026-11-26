/**
 * Entry point. Boots the Fastify app on PORT (default 8123; NEVER 8000 —
 * Honcho owns that port on Will's VM).
 */
import 'dotenv/config';
import { buildApp } from './app.js';

const PORT = Number.parseInt(process.env.PORT ?? process.env.KLUI_PORT ?? '8123', 10);
const HOST = process.env.HOST ?? '0.0.0.0';

if (!(Number.isInteger(PORT) && PORT > 0 && PORT < 65536)) {
  console.error(`PORT must be an integer 1..65535, got "${process.env.PORT ?? ''}" (default 8123)`);
  process.exit(78);
}

// Pitfall guard for Will's VM: Honcho permanently owns :8000.
if (PORT === 8000) {
  console.error('port 8000 is reserved for Honcho on this host — use PORT=8123 (the default)');
  process.exit(78);
}

if (process.env.NODE_ENV === 'production') {
  const secret = process.env.KLUI_SESSION_SECRET;
  if (!secret || secret.trim().length < 16) {
    console.error(
      'KLUI_SESSION_SECRET must be set to at least 16 characters in production (share links are derived from it)',
    );
    process.exit(78);
  }
  const share = process.env.KLUI_SHARE_SECRET;
  if (share !== undefined && share.trim().length > 0 && share.trim().length < 16) {
    console.error(
      'KLUI_SHARE_SECRET is set but shorter than 16 characters — refusing a weak share-link secret',
    );
    process.exit(78);
  }
}

const app = await buildApp();

try {
  await app.listen({ port: PORT, host: HOST });
  app.log.info(`klui server listening on http://${HOST}:${PORT} (docs at /docs, health at /healthz)`);
} catch (err) {
  app.log.error({ err }, 'failed to start klui server');
  process.exit(1);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    app.log.info({ signal }, 'shutting down');
    void app.close().then(() => process.exit(0));
  });
}
