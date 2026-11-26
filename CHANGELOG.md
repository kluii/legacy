# Changelog

Reconstructed from `git log` for the releases this repo has shipped. Keep-a-Changelog
form; new releases append a section at the top. Dates are the main-branch merge dates.

## [0.7.0] — 2026-11-19

Refactor and hardening pass (docs/09): no user-visible behaviour change except the new
password reset.

### Added

- Self-service password reset: `POST /auth/password-reset/request` + `/auth/password-reset/confirm`. `klp_` tokens are SHA-256-hashed at rest, single-use, 1h expiry, always-200 anti-enumeration, 503 `email_unavailable` when SMTP is not configured. Completing a reset bumps `password_changed_at` and thereby logs out every session minted before it. Contract surface 53 -> 55 paths.
- CI workflow (`.forgejo/workflows/ci.yml`) running gates A (build), B (lint), C (web + server tests) on pushes to main/dev and on PRs.

### Changed

- Behaviour-preserving module splits across server (imports, MCP tools, cards/boards/digest services) and web (api-client, live-board hooks, Account/CardDisplayModal/Board extraction).
- `me` reads the username from the DB on each session request (live propagation).
- Docs synced to the code (03-api, module map, AGENTS.md, baseline + report).

### Fixed

- SIGTERM close now drains live SSE sockets; the server exits promptly instead of hanging ~90s with listeners connected. Verified with a real SIGTERM test.
- `contract-e2e.test.ts` intermittent failure: file-parallelism race on the shared test DB, fixed via `sequence.concurrent: false` + `fileParallelism: false`.

## [0.6.2] — 2026-11-16

### Fixed

- Cards are droppable targets too, so a drop can land above OR below a card instead of missing the 8px gap between cards.

## [0.6.1] — 2026-11-16

### Fixed

- Intra-column reordering lands where the pointer is (slot indices count the rendered column including the dragged card).

## [0.6.0] — 2026-11-16

### Added

- Arbitrary card drops: `POST /cards/{id}/move` accepts `before`/`after` neighbour ids; the server ranks the card between them.
- Multi-tag board filters (match ANY selected tag).

### Changed

- Quieter board chrome.

## [0.5.0] — 2026-11-16

Round-2 pilot feedback release.

### Added

- `done` flag on cards: check a card off in place without moving it; exports render as a GFM task list.
- Link previews: server-rendered `og:image` card per board link (resvg), `noindex` on share URLs.
- Card read/edit split: a read-only display modal vs the editor modal.

### Changed

- Contrast raised across the board UI.

## [0.4.0] — 2026-10-27

### Added

- Daily digest (opt-in, per account): deterministic builder over attributed events (`actor_kind/label/user_id`), webhook and/or SMTP email (fail-closed), hourly pass in the sweeper, test-delivery route.
- UI wave: light theme, account menu, add-card modal, ASCII loading skeletons, harmonized board header, even column heights.

## [0.3.0] — 2026-10-21

Wave 2 — MCP parity and agent-safety hardening.

### Added

- MCP: `create_board`, `bulk_create_cards` (≤100 rich items), `rename_column`, `delete_column` → 18 tools total, 3 resources, 2 prompts.
- Conflict-safe card updates: optional `expected_updated_at` on `PATCH /cards/{id}` and MCP `update_card` (409 on mismatch).
- Board templates `classic`/`review`; one outbound webhook per board (public https only, best-effort, visible last_status).

### Removed

- `delete_board` from the MCP surface (round-3 safety ruling; permanent deletion stays UI-only).

## [0.2.0] — 2026-10-20

Round 3 (Gate-1 integrity) + wave 1.

### Added

- Board-scoped agent keys (`klub_…`): one-board reach, ro|rw, TTL, revocation, cap 20, REST-only. Per-key rate bucket.
- Card comments (REST + MCP `add_comment`/`list_comments` + SSE + exports), 100/card cap.
- Board filters (assignee/tag/text, client-side over loaded server state).
- Versioned Klui import (round-trip semantic equality) and Trello JSON import (preview→confirm, itemized loss reports).
- Honest purge countdown; admin user list route (real data).

### Fixed

- Fail-closed secrets (production refuses to boot without `KLUI_SESSION_SECRET`; empty share secret counts as unset).
- `/healthz` answers 503 when the database is down; truthful `share_url`/`archive_at`/`member_count` payloads.
- SSE reconnect with backoff + `Last-Event-ID` + `snapshot.required`; stale/access-lost states surfaced honestly.

## [0.1.1] — 2026-10-20

### Added

- Multi-tag cards with a board palette (creator-editable colors) + optional deadline dates.
- French legal pages, status-bar banner, Quick Fill moved behind a button (modal).

### Changed

- Drops always append to the end of the column ("last card stays last" rule); presence indicator removed.
- Landing uses real app screenshots; Dovetail design tokens across landing and app.

## [0.1.0] — 2026-10-19

Klui MVP.

### Added

- Accounts (username/email/password, GitHub OAuth env-gated; first account = instance admin), Boards home, share links (RO/RW, regenerate), member names, columns, 4-field cards with drag & drop, Quick fill.
- REST API (frozen registry, OpenAPI at `/docs`), one account API key per account, MCP server (12 tools at the time), SSE live board.
- Lifecycle: archive → 30-day read-only grace → purge; hourly sweeper; md/json exports.
- Self-host: multi-stage Dockerfile, docker compose (app + Postgres 17), `install.sh`; i18n EN/FR.

[0.6.2]: https://git.wyligr.fr/WyliGr/klui/pulls/67
[0.6.1]: https://git.wyligr.fr/WyliGr/klui/pulls/66
[0.6.0]: https://git.wyligr.fr/WyliGr/klui/pulls/65
[0.5.0]: https://git.wyligr.fr/WyliGr/klui/pulls/64
[0.4.0]: https://git.wyligr.fr/WyliGr/klui/pulls/59
[0.3.0]: https://git.wyligr.fr/WyliGr/klui/pulls/36
[0.2.0]: https://git.wyligr.fr/WyliGr/klui/pulls/32
[0.1.1]: https://git.wyligr.fr/WyliGr/klui/pulls/17
[0.1.0]: https://git.wyligr.fr/WyliGr/klui/pulls/6
