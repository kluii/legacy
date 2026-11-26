import type { FastifyRequest } from 'fastify';

/** Public base URL for share links and agent copy blocks (KLUI_BASE_URL wins). */
export function baseUrl(req?: FastifyRequest): string {
  const configured = process.env.KLUI_BASE_URL?.replace(/\/+$/, '');
  if (configured) return configured;
  if (req) {
    const proto = req.protocol || 'http';
    return `${proto}://${req.headers.host ?? 'localhost'}`;
  }
  return `http://localhost:${process.env.PORT ?? process.env.KLUI_PORT ?? '8123'}`;
}
