/**
 * Contract safety net: any registry route WITHOUT a real implementation
 * (routes/implemented.ts) answers exactly 501 {error:"not_implemented",
 * hint:"ships in v1"} instead of falling through to the 404 handler.
 *
 * Today the registry and the implementation set are in sync, so this registers
 * nothing. Keep it: the day a route lands in contracts/routes.ts before its
 * handler, the API answers a shaped 501 with validated request schemas rather
 * than a bare 404. Guards (requireLevel/requireCreator) are intentionally NOT
 * attached — a stub must answer 501 to any caller so the frozen shapes stay
 * observable; attaching auth to a route happens with its real preHandler.
 */
import type { FastifyInstance } from 'fastify';
import { contractResponses, type ContractRoute } from '../contracts/common.js';
import { routeMethod, routePath, ROUTES } from '../contracts/routes.js';
import { NOT_IMPLEMENTED } from '../lib/errors.js';
import { IMPLEMENTED_ROUTES, routeKey } from './implemented.js';

export function registerContractRoutes(app: FastifyInstance): void {
  for (const route of ROUTES) {
    if (IMPLEMENTED_ROUTES.has(routeKey(route.method, route.path))) continue;
    app[routeMethod(route)](routePath(route), { schema: buildStubSchema(route) }, async (_req, reply) => {
      // Real routes are skipped above; whatever lands here is contract-only.
      return reply.code(501).send({ ...NOT_IMPLEMENTED });
    });
  }
}

function buildStubSchema(route: ContractRoute) {
  return {
    ...(route.params ? { params: route.params } : {}),
    ...(route.querystring ? { querystring: route.querystring } : {}),
    ...(route.body ? { body: route.body } : {}),
    response: contractResponses(route),
    summary: route.summary,
    description: route.okDescription,
    tags: [route.tag],
    ...(route.minLevel !== 'public'
      ? { security: [{ bearer: [] }, { sessionCookie: [] }] as { [label: string]: readonly string[] }[] }
      : {}),
  };
}
