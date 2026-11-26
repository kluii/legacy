/**
 * THE route registry — one entry per docs/03 endpoint, in docs order.
 * Scaffold-owned (plan §S): workers consume `ROUTES` + the per-domain arrays
 * via named exports; new endpoints get appended HERE, nothing re-declared.
 *
 * 53 endpoints total (auth, me/key+digest, instance, boards/keys/webhooks,
 * share/members/connections, tags, content/comments, exports, SSE, admin, imports).
 * NOTE (reported, not silently fixed): plan T3 references `POST /boards/:id/links/open`
 * which does NOT exist in docs/03 — the frozen contract follows docs/03 (the plan
 * resolves discrepancies in docs/03's favor). Workers adding it must extend this
 * registry first.
 */
import { ADMIN_ROUTES } from './admin.js';
import { AUTH_ROUTES } from './auth.js';
import { BOARDS_ROUTES } from './boards.js';
import { CONTENT_ROUTES } from './content.js';
import { EVENTS_ROUTES } from './events.js';
import { EXPORTS_ROUTES } from './exports.js';
import { IMPORTS_ROUTES } from './imports.js';
import { INSTANCE_ROUTES } from './instance.js';
import { ME_ROUTES } from './me.js';
import { SHARE_ROUTES } from './share.js';
import { TAGS_ROUTES } from './tags.js';
import type { ContractRoute } from './common.js';

/** Every docs/03 endpoint, as scaffold-registered stubs. */
export const ROUTES: ContractRoute[] = [
  ...AUTH_ROUTES, // 5: signup, login, logout, github, github/callback
  ...ME_ROUTES, // 7: GET/PATCH /me, key regenerate/revoke, GET/PATCH digest, digest test
  ...INSTANCE_ROUTES, // 1: public instance name
  ...BOARDS_ROUTES, // 7: list, create, state, meta, archive, restore, delete
  ...TAGS_ROUTES, // 2: board tag palette get/upsert (round-1)
  ...SHARE_ROUTES, // 5: share, members, connections list/update/revoke
  ...CONTENT_ROUTES, // 12: cards create/list/bulk/patch/move/delete + columns create/patch/delete + comments list/create/delete
  ...EXPORTS_ROUTES, // 2: export.md, export.json
  ...IMPORTS_ROUTES, // 3: Klui round-trip restore + Trello preview/confirm (round-5)
  ...EVENTS_ROUTES, // 1: SSE
  ...ADMIN_ROUTES, // 2: instance admin user list + password reset (round-3)
];

/** Fastify method key for a registry entry. */
export function routeMethod(r: ContractRoute): 'get' | 'post' | 'put' | 'patch' | 'delete' {
  return r.method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
}

/** Absolute fastify path (registry paths are relative to the /api/v1 base). */
export function routePath(r: ContractRoute): string {
  return `/api/v1${r.path}`;
}
