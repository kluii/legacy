import { vi } from 'vitest';

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function mockFetch(routes: Record<string, unknown | ((init?: RequestInit) => unknown)>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? 'GET';
    const key = `${method} ${url}`;
    const direct = routes[key];
    const wildcard = Object.entries(routes).find(([pattern]) => {
      if (!pattern.includes('*')) return false;
      const [patternMethod, patternPath] = pattern.split(' ');
      if (patternMethod !== method) return false;
      const prefix = patternPath.slice(0, patternPath.indexOf('*'));
      return url.startsWith(prefix);
    })?.[1];
    const route = direct ?? wildcard;
    if (route === undefined) {
      return jsonResponse({ error: 'not_found', hint: `no fixture for ${key}` }, 404);
    }
    if (typeof route === 'function') return route(init);
    if (route instanceof Response) return route.clone(); // a Response body is single-use; clone so two consumers (e.g. PageShell + page both hitting /me) each get a fresh body
    return jsonResponse(route);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

export function deferredResponse(body: unknown, status = 200) {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>((r) => {
    resolve = r;
  });
  return { promise, resolve: () => resolve(jsonResponse(body, status)) };
}
