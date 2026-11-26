/**
 * Bootstrap plugin (docs/02 §1 "Scheduler"): in-process hourly tick for the
 * lifecycle sweeper (archive → purge) plus the digest pass, and the outbound
 * webhook dispatcher wiring.
 */
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import { runSweep } from '../services/lifecycle.js';
import { setOutboundDispatcher } from '../realtime/bus.js';
import { deliverWebhook } from '../services/webhooks.js';

export const SWEEP_INTERVAL_MS = 60 * 60 * 1000;

/**
 * One sweeper tick. Idempotent (a re-run changes nothing already swept):
 *   - archive when archive_at <= now && archived_at IS NULL
 *   - purge archived_at + 30 days, in one transaction
 *   - then the digest pass (services/digest)
 * Comparison in UTC only (Date.now()); archive_at is an absolute timestamptz.
 */
export function runSweeperTick(log?: FastifyBaseLogger, now: Date = new Date()): void {
  void runSweep(now, undefined, log)
    .then((result) => {
      if (result.archived || result.purged || result.digests.sent) {
        log?.info(
          { archived: result.archived, purged: result.purged, digests: result.digests },
          'sweeper: lifecycle + digest pass complete',
        );
      } else {
        log?.debug('sweeper tick: nothing due');
      }
    })
    .catch((err: unknown) => log?.error({ err }, 'sweeper tick failed'));
}

export const bootstrapPlugin = fp(
  async (app: FastifyInstance, opts: { enableSweeper?: boolean } = {}): Promise<void> => {
    // Webhooks stay active even when the hourly sweeper is disabled (tests).
    setOutboundDispatcher((boardId, event) => {
      void deliverWebhook(app.prisma, boardId, event);
    });
    if (opts.enableSweeper === false) return;
    const timer = setInterval(() => runSweeperTick(app.log), SWEEP_INTERVAL_MS);
    timer.unref(); // never keep the process alive just for the tick (tests!)
    app.addHook('onClose', async () => {
      clearInterval(timer);
    });
    app.log.info('bootstrap: hourly lifecycle sweeper registered');
  },
  { name: 'klui-bootstrap' },
);
