import { contractResponses } from '../contracts/common.js';
import { ROUTES, routePath } from '../contracts/routes.js';

/**
 * OpenAPI/validation schema for an implemented route, taken from the frozen
 * contract registry. The 501 stub response is dropped once the route is real.
 */
export function schemaFor(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
): Record<string, unknown> {
  const route = ROUTES.find((r) => r.method === method && routePath(r) === path);
  if (!route) throw new Error(`no contract route for ${method} ${path}`);

  const response = contractResponses(route);
  delete response['501'];

  return {
    ...(route.params ? { params: route.params } : {}),
    ...(route.querystring ? { querystring: route.querystring } : {}),
    ...(route.body ? { body: route.body } : {}),
    response,
    summary: route.summary,
    ...(route.okDescription ? { description: route.okDescription } : {}),
    tags: [route.tag],
    ...(route.minLevel !== 'public'
      ? { security: [{ bearer: [] }, { sessionCookie: [] }] as { [label: string]: readonly string[] }[] }
      : {}),
  };
}
