# PENGU — MVP Phase 1

Mobile-first dark icy neo-noir penguin battle PWA. No player cap by default (`MAX_ACTIVE_PLAYERS=0`), nightly server-authoritative deterministic fights, double-entry ledger, BSC (testnet) USDT deposits, manual-review withdrawals.

**Modular monolith.** No Kubernetes/Kafka/WebSockets yet. Next.js PWA + Go + PostgreSQL + Valkey (shared rate limits, optional) + Caddy + Docker Compose + Cloudflare. Scaling toward ~50k concurrent players: stateless API replicas, Postgres as source of truth, Valkey only for ephemeral shared state.

## Layout

- `apps/web` — Next.js 15 PWA (design system, `/design-lab`, all game screens)
- `apps/api` — Go API + night worker (`cmd/api`, `cmd/worker`, `internal/*`)
- `packages/contracts` — `openapi.yaml`, the single API contract both sides implement
- `migrations` — PostgreSQL schema (golang-migrate)
- `deploy` — `docker-compose.yml`, `Caddyfile`, Dockerfiles
- `scripts` — `backup.sh` (encrypted, offsite), `restore-test.sh`, `loadtest.js` (k6)

## Dev quickstart

```bash
cp .env.example .env
make db-up          # postgres:16 container
make migrate-up     # apply migrations
make dev-api        # Go API on :8080
make dev-web        # Next.js on :3000 (design lab at /design-lab)
make dev-worker     # night worker (23:55 lock, 00:00 matchmake/simulate/settle)
```

## Rules that matter

- All balance changes go through the append-only double-entry ledger with an `Idempotency-Key`.
- Voucher Coins: never withdrawable, never stakeable, never transferable.
- Combat is server-authoritative and deterministic; the client only renders server replay events.
- Deposit crediting validates chain/contract/sender/recipient/amount/finality server-side and is exactly-once.
- Treasury signing key is NEVER on the app server; withdrawals are operator-approved.
- No real USDT until BSC testnet passes end-to-end.

See `.env.example` for all configuration.

## Hideout core (phase 1)

The world is one city of penguins run by crime families. Each player's family gets a hideout in a
district of the city (`apps/api/internal/hideout`). Every district runs one racket (ice, pearls,
contraband or arms); fish is the common currency of the street. Goods accrue lazily
(`stored + perHour × elapsed`, capped by the stash house, no global ticks), buildings sit in
slots, and one timed construction runs at a time. A finished build completes on the player's next
request, or within ~2s via the worker (`scheduled_events`, claimed with `FOR UPDATE SKIP LOCKED`,
safe across replicas). Goods are in-game materials outside the money ledger; anything that
converts them to Cash must go through `ledger.Post`. Balance numbers: `hideout/catalog.go`
(`CatalogVersion`). Endpoints: `/api/v1/hideout*` in `packages/contracts/openapi.yaml`.

### Turf wars (district = team)

Every district is a team. When loadouts lock, each fighter with a hideout also escrows
`TURF_STAKE_COINS` and their district is frozen for the night (`turf_members`). Matchmaking
prefers opponents from a rival district. After the fights, districts are ranked by win rate;
the top district's fighters split every fighter's turf stake (minus `TURF_HOUSE_CUT_PCT`), and
the other districts' fighters lose theirs. Ties at the top share the pot; a full tie refunds
everyone. All money moves through `ledger.Post` with per-user idempotency keys
(`internal/night/turf.go`). Families can move district once per `DISTRICT_MOVE_COOLDOWN_HOURS`.
One coin is displayed as `COIN_VALUE_TOMAN` toman (default 1000).

### Messages, notifications and progression

Players send private messages (`/api/v1/messages/{username}`), talk in their district's room
(`/api/v1/district-chat`, the team channel), and can block each other. Clients poll
`/api/v1/unread` for badges and page history by message id; there are no WebSockets. The
notification feed records finished builds, fight and turf results, DMs (one unread entry per
sender), achievements and streak claims. `internal/progress` adds mafia ranks from level
(level = 1 + floor(sqrt(xp / 40))), a daily streak, and achievements. Progression rewards are
XP and hideout goods only, never coins, because coins are money and only move through the ledger.

### Playing the test build

Run Postgres, the API and the web app (see Development above), then open `/dev-login` and pick
any username. On `/activate`, paste any `0x` + 64 hex characters as the deposit (fake-money mode)
to get 1000 coins. Then:

- **Hideout** (`/hideout`): build a fish market and a racket; goods tick up live.
- **City** (`/city`): see the four districts, last night's turf war, and move your family.
- **Inbox** (`/messages`): message another player by name, talk in your district's room, and
  read alerts.
- **Profile** (`/profile`): rank, level, daily streak and achievements.
- **Home → "DEV: Run Fake Fight"**: runs a whole night at once with eight fighters (seven bots plus
  you), including the turf war. The results show up in Battle, City and Alerts.

## Knowledge graph (graphify)

The repo is indexed into a queryable knowledge graph with [graphify](https://graphify.net/)
(`pip install graphifyy` / `uv tool install graphifyy`). The graph is rebuilt automatically by
git hooks (`post-commit` / `post-checkout`) after every commit.

- Output lives in `graphify-out/` (gitignored): `graph.html` (interactive), `GRAPH_REPORT.md`
  (highlights), `graph.json` (queryable).
- Ask the AI assistant (Claude Code, Codex, Cursor, Gemini CLI, …): `graphify query "<question>"`,
  `graphify explain "<concept>"`, `graphify path "<A>" "<B>"`.
- Rebuild after code changes: `graphify update .` (AST-only, no API cost).
- Full re-index (includes docs/PDFs/images via your assistant's model): `/graphify .` inside the
  AI assistant, or `graphify .` in a terminal once an LLM API key is configured.
