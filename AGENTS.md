# AGENTS.md — Klui

Agent-first, disposable, self-hostable kanban. Monorepo: `server/` (Node 22, Fastify 5,
Prisma 6, Postgres 17) + `web/` (React 19, Vite 7, Tailwind 4). npm workspaces, no pnpm.
TypeScript strict, `noUnusedLocals`, `noUnusedParameters`, **zero `any`, zero `@ts-ignore`** — keep it that way.

Read `docs/00`–`docs/05` for depth. What follows is what you cannot infer from the code.

## Gates — run these, in order, before you call anything done

```bash
npm ci
docker compose -f docker-compose.dev.yml up -d --wait    # dev DB on port 5433 (5432 is another service's)
cp .env.example .env                                      # set DB_PASSWORD
cp server/.env.example server/.env                        # DATABASE_URL → localhost:5433

npm run build          # Gate A: web tsc --noEmit + vite build, then server tsc
npm run lint           # Gate B: zero errors
npm run format:check   # Gate B: zero diffs (prettier; *.css under web/src is intentionally ignored)
npm run test -w server # Gate C: 205+ passing, needs the dev DB, runs in ONE fork on purpose
npm run test -w web    # Gate C: 166+ passing
```

You may raise test counts. Never lower them, skip a test, or loosen an assertion to go green —
revert your change instead.

## Frozen contract (server/src/contracts/)

The 53-route registry is **the** API contract: zod validation and OpenAPI both generate from it.
Adding a route means editing `contracts/routes.ts` (or its per-domain files) **and**
`routes/implemented.ts` — never one without the other. Existing paths, methods, fields and error
codes do not change. Error payloads stay `{error, hint}`; hint wording may improve, codes may not.

## Migrations are forward-only and replayed on every deploy

The container entrypoint is `prisma migrate deploy && node server/dist/server.js` — your migration
runs against a LIVE database with real data. Never edit an applied migration. New migrations are
additive only: new tables, nullable columns, columns with defaults, indexes. No `DROP`, no
`RENAME`, no narrowing types, no `NOT NULL` without default. If you think one is needed, stop and
report it.

## Config is frozen

Existing `KLUI_*`/`DATABASE_URL`/`PORT`/`APP_PORT`/`DB_PASSWORD` names and meanings do not change;
a deploy that worked must keep working with the same `.env`. New settings are optional-only, with
defaults. Dev uses port **5433** for Postgres on purpose (the host may run its own on 5432); the
app listens on 8080 in-container, 8123 in local dev — never 8000 (reserved on the maintainer's VM).
Release version is bumped in BOTH `server/package.json` and `web/package.json` (`/healthz` reads it).

## Traps this repo sets for newcomers

- `npm run test -w server` needs the dev DB up; it runs single-forked because parallel files raced
  lifecycle sweeps on the shared database. Do not parallelize it again.
- `@fastify/static` snapshots the asset list at boot (`wildcard: false`): after every `web/dist`
  rebuild, RESTART the server or the new `index-*.js` 404s to a blank page with no console error.
- dnd-kit under jsdom needs the pointer-capture stubs in `web/test/setup.ts` — if a Radix test
  throws, that's where to look.
- Cards are BOTH draggable and droppable (droppable id `card:<id>`; dnd-kit forbids a shared id).
  Removing either half resurrects the "drop always lands at column end" bug.
- Mutations merge by id, never blind-append: an SSE echo can beat its own HTTP response and
  duplicate the row (`hooks/live-board/reducer.ts`, `mergeById`).
- Card `position` is an integer rank with 1024 gaps, resolved between the neighbours the client
  SAW (`before`/`after` ids), never from a client-computed index. Renumber only on gap exhaustion.
  See `server/src/lib/rank.ts` and `server/src/services/cards/positions.ts`.
- On a board page, wait on `domcontentloaded` + a selector in e2e: `networkidle` never fires (SSE).
- Share links are credentials: `noindex`, never logged, never in errors or sitemaps.

## Git

Branches `feat|fix|docs|refactor|style|test|chore/<name>`, Conventional Commits, PRs only —
never push to `main` or `dev` directly. One module per commit for refactors; bugfixes get their
own `fix:` commit + test, never smuggled into a move. `docs/07-capabilities.md` is the truth table
for what shipped and how it is verified; update it when behavior moves.

## Product rules that shape code decisions

- A board is short-lived by design: hourly sweep archives then purges at `archived_at + 30d`.
  That deletion is a feature.
- Explicitly out of scope, don't build them: Gantt/calendar, presence, SSO, marketplace sync,
  built-in LLM, notification bus, multi-agent claim/lease.
- Marketing copy lives in `web/src/lib/i18n/{en,fr}.json` and must match the code in the same
  commit (e.g. "18 MCP tools", "30 d grace").
- First paint < 1s; no telemetry, ever.
