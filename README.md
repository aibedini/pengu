# PENGU — MVP Phase 1

Mobile-first dark icy neo-noir penguin battle PWA. Max 1,000 active players, nightly server-authoritative deterministic fights, double-entry ledger, BSC (testnet) USDT deposits, manual-review withdrawals.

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

## City core (phase 1)

City building lives in `apps/api/internal/city`: one city per player on an island, resources that
accrue lazily (`stored + perHour × elapsed`, capped by the warehouse, no global ticks), buildings
per slot, and one timed construction at a time. A finished build completes on the player's next
request, or within ~2s via the worker (`scheduled_events`, claimed with `FOR UPDATE SKIP LOCKED`,
safe across replicas). City resources are in-game materials outside the money ledger; anything
that converts them to Cash must go through `ledger.Post`. Balance numbers: `city/catalog.go`
(`CatalogVersion`). Endpoints: `/api/v1/city*` in `packages/contracts/openapi.yaml`.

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
