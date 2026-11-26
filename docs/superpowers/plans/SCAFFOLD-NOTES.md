# SCAFFOLD-NOTES — what boots, what's stubbed (plan section S)

Scaffold of the Klui monorepo on branch `feat/scaffold` (branched from `origin/dev`, a1f300c).
Everything below is verified: `npm test` green (63 tests), `npm run build` clean, server booted on
:8123 against the dev Postgres, OpenAPI served, every contract route returns the frozen 501 shape.

## What boots

```bash
# 1. deps
npm install                       # root; npm workspaces hoist server/ + web/

# 2. dev database (Postgres 17 on host port 5433 — NOT 5432, NOT 8000)
cp .env.example .env              # provides DB_PASSWORD for compose
docker compose -f docker-compose.dev.yml up -d --wait   # or: npm run db:up

# 3. server env + schema
cp server/.env.example server/.env   # DATABASE_URL points at localhost:5433/klui
npm run db:migrate                   # prisma migrate deploy (client generates on demand)

# 4. run
npm run dev:server     # Fastify on :8123 (tsx watch)
npm run dev:web        # Vite on :5173, /api + /mcp proxied to :8123
npm run build          # web (vite) then server (tsc) — sequential, VM has 4GB RAM
npm test               # server (53) + web (10) vitest suites
```

Server on :8123 serves, without the SPA build: `/healthz`, `/docs` (Swagger UI), `/openapi.json`,
`/api/v1/openapi.json` and the 32 contract stubs. With `web/dist` present (after
`npm run build -w web`) it also serves the SPA statically with an index.html catch-all.

## What's stubbed (by design — ships in later tasks)

- **All 32 docs/03 REST routes** answer exactly `501 {error:"not_implemented", hint:"ships in v1"}`.
  Request zod schemas ARE wired (invalid bodies get `400 {error:"bad_request", hint:…}`).
- **`POST /me/key/regenerate`, `DELETE /me/key`** — documented, no body.
- **`/mcp`** (GET/POST/DELETE) — same 501 stub; TODO(T6) mounts `@modelcontextprotocol/sdk` streamable
  HTTP with the same credential middleware (docs/04). Not part of the docs/03 registry.
- **`plugins/auth.ts`** — session path fully works (jose HS256, HTTP-only, SameSite=Lax,
  `KLUI_SESSION_DAYS` default 30). `resolveCredential` for `klui_` (TODO T5) and `sl_` (TODO T3)
  return null. Guards (`requireLevel`/`requireCreator`) 401/403 correctly but full per-board
  server-side level resolution is T3. Stubs intentionally do NOT attach guards so the 501 shape is
  observable; workers attach them when implementing a route.
- **`plugins/bootstrap.ts`** — hourly sweeper tick registered + logged, no-op until T7.
- **Web pages** (Landing/Auth/Boards/Account/Board at `/b/:token`) — dark shell + footer + i18n
  only; W2 fills them.

## Contract ownership (frozen — workers must not edit shapes)

- `server/src/contracts/*.ts` — zod schemas + `ContractRoute` registry (`routes.ts`, 32 entries:
  auth 5 · me/key 3 · boards 7 · share 5 · content 9 · exports 2 · realtime 1).
- `server/prisma/schema.prisma` + `migrations/20261019145513_init/` — models per docs/02 §3.
- `server/src/lib/{errors,rank}.ts`, `server/src/plugins/auth.ts` — the one error shape,
  `positionBetween`/`renumberPositions`, credential resolution + guards.
- `web/src/lib/theme.ts` (`tagColor`), `web/src/lib/i18n/*`, `web/src/components/{Footer,PageShell}.tsx`.

If a worker needs a shape contracts don't provide: STOP and report, no local re-declarations.

## Decisions made under docs ambiguity (flagged, not silently "fixed")

1. **minLevel** covers 5 values, not 3: `public | any | ro | rw | creator` — auth routes are public
   and `/me`, `/me/key/*`, board list/create are "any valid credential" (not board-scoped); docs/03's
   creator|rw|ro stays for board-scoped routes.
2. **Archive scheduling fields** (docs/03 says only "Archive after"): `archive_after_days`
   (10|20|30|null) OR `archive_on` (`YYYY-MM-DD` → 23:59:59 UTC), never both — mirrors plan T2's own
   test language. Absent/null ⇒ Never.
3. **`PATCH /columns/{id}`, `PATCH /cards/{card_id}`, share body** — at-least-one-field refines;
   cards/columns referenced by name-or-id (`column` field) per docs/03 #3.
4. **No-body routes** (`/me/key/*`) take no body; `meta`/`restore` bodies are nullish (empty = no-op).
5. **SSE events response schema** is `z.string()` (text/event-stream frames) — OpenAPI documents the
   semantics; real framing arrives with T6.
6. **Footer credit** is an i18n key (`footer.made_with`) whose value stays the exact English literal
   in fr.json too — satisfies Will's standing rule (mandated text on every page) and the
   no-hardcoded-strings rule. If Will prefers a real translation, change `fr.json` only.
7. **OpenAPI JSON** is served at `/openapi.json` AND `/api/v1/openapi.json` (task text vs docs/03 #1
   — both, no discrepancy left unserved). Swagger UI at `/docs`.
8. **`X-Klui-Level`** header hook is wired: it emits once a credential has a resolved level. Stubs
   never resolve levels (no auth yet), so the header appears when T3+T5 land.
9. **zod**: contracts import `zod/v4` (classic `import "zod"` is v3-core and incompatible with
   `fastify-type-provider-zod@5`). zod pinned `^3.25.76` (dual v3/v4 package, provider peer range).

## Docs discrepancies found (reporting, not silently rewriting)

1. **Plan T3 references `POST /boards/:id/links/open`** (auto-connect on first board SPA open) —
   it does NOT exist in docs/03. The frozen contract follows docs/03 (the plan itself resolves
   discrepancies in docs/03's favor). Whoever implements T3 must extend `contracts/` +
   `routes.ts` FIRST, then implement.
2. **`KLUI_INSTANCE_NAME` has no serving endpoint.** docs/01 §5.1 says the landing shows the
   instance name from env, but docs/03 defines no config/instance endpoint. W2 (T8) will need one —
   needs a Will/Hermes decision (add e.g. `GET /api/v1/instance` to docs/03, or bake it into the
   built SPA). Reported here; nothing guessed.

## npm 12 install-script security (not disabled silently)

npm 12 blocks postinstall/preinstall of untrusted packages. Root `package.json` carries BOTH
`trustedDependencies` (unversioned names — the older npm field) and `allowScripts`
(name@version, the npm 12 field; approving unversioned names did NOT work with npm 12.0.2).
Approved: `esbuild`, `prisma`, `@prisma/client`, `@prisma/engines` — the only packages whose
scripts run by default; nothing security-sensitive beyond the default allowlist. Consequence: when
you bump one of those majors, re-approve (`npm install-scripts approve <pkg>@<new-version>`), or
esbuild binaries may need `npm rebuild esbuild`. `npm audit` shows 8 known advisories in dev-chain
deps (vite/vitest transitive) — left as-is for scaffold; revisit before release (T12).

## Port rules on this VM (pitfalls)

- **8000 = Honcho** (docker-proxy listens on 127.0.0.1:8000). `server.ts` refuses to boot on 8000
  (exit 78). Default is 8123.
- **5433** = dev Postgres host mapping (some other Postgres may own 5432 later; keep 5433).
- Builds run sequentially (`npm run build` is web-then-server); tests share one dev Postgres and run
  forks sequentially (`maxConcurrency: 1`).

## Test map

- `server/test/rank.test.ts` — 1024 gaps, head/mid/tail, exhaustion → null, renumber list.
- `server/test/errors.test.ts` — the one `{error,hint}` shape (HttpError → internal → 404 → 400).
- `server/test/contract.test.ts` — every registry route 501s exactly + OpenAPI artifacts.
- `server/test/healthz.test.ts` — `{version, db:"up"}` on the real container; `db:"down"` on a dead
  client (never throws).
- `web/test/theme.test.ts` — hue = hash(tag) mod 360, deterministic, hsl string.
- `web/test/footer.test.tsx` — mandatory footer link on PageShell + a page (Landing).
- `web/test/i18n.test.ts` — key parity en/fr, fallback, interpolation.
