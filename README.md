# Klui

> **Stop spending time managing your tasks, complete them.**

A disposable, agent-first, self-hostable kanban. Create a board, share **one link** (read-only or read & write), let each teammate plug their own AI agent through a per-account REST API + MCP server — and when the project ends, the board **archives itself and gets purged**. Nothing lingers, unlike your Trello graveyard.

<p align="center"><img src="web/public/screenshots/board.png" alt="Klui board — dark Dovetail, multi-tag cards, deadline chips, append-only snap DnD" width="800"></p>

## Why

| Trello pain                                        | Klui answer                                                                                                                |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Free tier breaks once you juggle projects & people | Self-hosted: unlimited boards, zero paywall                                                                                |
| Machine à gaz — loud, slow, feature zoo            | A card is a few fields. The board is the product. First paint < 1s                                                         |
| AI only via connectors, endless token hunt         | One account key + one MCP endpoint covers every board you're connected to. Copy-paste config, OpenAPI included             |
| Dead boards linger forever                         | Chosen at creation: `Archive after 10/20/30/Custom/Never` → read-only → purged after 30 days. md/json exports before death |

## Quickstart

**Docker Compose (recommended)** — from a clone:

```bash
git clone https://git.wyligr.fr/WyliGr/klui.git && cd klui
export DB_PASSWORD=$(openssl rand -hex 16)
export KLUI_SESSION_SECRET=$(openssl rand -hex 32)
docker compose up -d --build
# → http://localhost:8080 — first account created is the instance admin
```

Secrets (fail-closed): in production the server REFUSES to boot without a
`KLUI_SESSION_SECRET` (16+ chars). `KLUI_SHARE_SECRET` is optional — an empty
value is treated as unset and falls back to the session secret; set it to get a
separate HMAC material for share links. Rotate = regenerate, restarting the app;
because share URLs carry a derived token, regenerating a board link in settings
stays the per-board rotation tool for links.

Optional env: `KLUI_INSTANCE_NAME` (displayed where the app says "Klui") and
`KLUI_CONTACT_EMAIL` (fills the contact / operator placeholders on the legal pages).

**One-liner (wraps the same thing):**

```bash
curl -fsSL <install-url>/install.sh | bash      # flags: --port, --url, --update
```

**Docker run:** secondary path — boot `postgres:17-alpine` alongside and pass `DATABASE_URL`; the app image is built from this repo (`docker build -t klui .`). See `docs/05-deployment.md`.

## Connect your agent (60 seconds)

1. Sign in, open the **Account panel** → generate your API key (`klui_…`, shown once).
2. Copy this MCP config into your agent:

```json
{
  "mcpServers": {
    "klui": {
      "url": "{{BASE_URL}}/mcp",
      "headers": { "Authorization": "Bearer {{KEY}}" }
    }
  }
}
```

3. Or drive the REST API directly — full OpenAPI at `/docs`:

```bash
curl -s -X POST $BASE/api/v1/boards/$ID/cards \
  -H "Authorization: Bearer ***" -H "Content-Type: application/json" \
  -d '{"title":"Set up repo","column":"To Do","assignee":"alice","tags":["infra"],"due_at":"2026-11-02"}'
```

One key, every board the account is connected to (owner ships `creator` powers).
MCP tools (18): `list_boards, get_board, create_board, list_cards, create_card,
bulk_create_cards, update_card, move_card, delete_card, add_column, rename_column,
delete_column, list_members, list_comments, add_comment` + owner-gated `archive_board,
restore_board, set_share_mode`. **`delete_board` is deliberately absent from the MCP surface**

Need a _safer_ agent? Issue a **board-scoped key** (round-4) from board settings:
`POST /boards/{id}/keys {level: ro|rw, label?, expires_in_days?}` → a `klub_…`
token that reaches ONLY that board, revocable any time. MCP stays account-key scoped.
(Will's round-3 ruling; Trello also withholds permanent deletion from its MCP) —
deletion happens through the app UI with its type-the-name confirmation.

## The product in one screen

- **Board** — header: countdown to archive, Share, and the "Connect an agent" ghost button. No presence bar by design: anyone with the link can act, no audience to perform for.
- **Cards** — title, optional description/assignee, **up to 8 tags in the board's palette** (creator edits tag colors), optional **due date** rendered as a mono chip (accent tint within 48h, struck-through grey once overdue). Snap drag & drop, keyboard-accessible, **append-only within a column** — the last card stays last unless you route through a transition column.
- **Quick fill** — a button in the board header opens a modal: paste a task list, pick the column, cards append.
- **Board settings (creator)** — share link + RO/RW toggle + regenerate, **tag palette color editor**, members (the only valid assignees), archive date, connected accounts (change level / revoke), Delete now (type-the-name confirmation).
- **Lifecycle** — archive date reached → read-only + 30-day grace (+ exports) → silent purge. Restore during grace.
- **Daily digest (opt-in, per account)** — deterministic (no LLM) summary of what agents and humans did, plus your overdue/today/tomorrow cards, delivered to a webhook and/or email at a server-local hour. Empty digests send nothing.

## Self-hosted, privacy-first

- **One strictly functional session cookie.** No trackers, no analytics, no third-party cookies — the whole point is the board, not the audience.
- **Built-in legal pages (FR)** at `/legal`: Mentions légales, Confidentialité (RGPD-style but honest: what the instance stores, retention, operator = data controller), CGU. They are templates the instance operator adapts — placeholders read `KLUI_INSTANCE_NAME` / `KLUI_CONTACT_EMAIL`.
- **`robots.txt` never exposes private share boards** (`/b/*` is disallowed); `sitemap.xml` lists only public pages.

## Docs

- `docs/00-overview.md` — pitch, goals, anti-goals (the feature junkyard)
- `docs/01-product.md` — every screen, the style guide, round-1 rulings (tags, deadlines, append-only, no presence)
- `docs/02-architecture.md` — Fastify + Prisma + Postgres, SSE, security model
- `docs/03-api.md` — the REST contract (multi-tag / due-date / append-only) · `docs/04-mcp.md` — the MCP surface
- `docs/05-deployment.md` — env, backups, reverse proxy notes · `docs/06-roadmap.md` — v1 acceptance + junkyard rules
- `docs/07-capabilities.md` — the current capability matrix: decision → implemented → verified → limits

<p align="center"><em>Made with &lt;3 by <a href="https://wyliam.dev">Wyliam</a></em> — MIT licensed.</p>
