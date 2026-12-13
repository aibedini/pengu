# /admin/v1 — Backend Contract for Codex

Status: **DRAFT — every endpoint below is already consumed by the admin frontend
(`admin/` Next.js app) via its mock layer.** The frontend is complete; the Go
backend (`apps/api`) currently exposes **zero** `/admin/v1` endpoints. Build all of these.

## Ground rules (non-negotiable)

1. **Auth** — WebAuthn/passkey only for admins, never passwords. Player sessions
   are never accepted on `/admin/v1/*`. Short-lived HttpOnly cookie + step-up
   (WebAuthn) for role-changing / money-movement actions.
2. **RBAC** — Re-check every permission on every request server-side. The frontend
   mirror lives in `admin/src/lib/permissions.ts` (`ROLE_PERMISSIONS`) — implement
   the same matrix, do not trust client claims.
3. **Audit** — Every mutation writes an immutable `audit_events` row (append-only,
   no UPDATE/DELETE) with `admin_id, action, target_type, target_id, reason,
   reference, request_id`. Sensitive actions reject missing `reason`.
4. **Idempotency** — Ledger, grants, withdrawals and fight settlement require an
   `Idempotency-Key`; the same key + payload never double-applies.
5. **Double-entry ledger** — All balance changes (fights, deposits, withdrawals,
   grants, adjustments) post matching debit/credit entries transactionally.
6. **Two-man rule** — SUPER_ADMIN role changes, ledger adjustments ≥ threshold and
   high-value withdrawals require a second independent approver.
7. **Pagination** — List endpoints return `{ items, total, page, pageSize }`.

---

## A0 — Auth

| Method | Path | Permission | Notes |
|---|---|---|---|
| POST | `/admin/v1/auth/webauthn/challenge` | — | `{ handle }` → assertion options |
| POST | `/admin/v1/auth/webauthn/verify` | — | assertion → HttpOnly session cookie |
| POST | `/admin/v1/auth/logout` | — | revoke current session |
| GET | `/admin/v1/auth/session` | — | `AdminSession` or 401 |

## A1 — Dashboard

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/admin/v1/dashboard` | `dashboard.view` | `DashboardStats` incl. `nightFight` widget + `alerts[]` |

## A2 — Users & waitlist

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/admin/v1/users` | `users.view` | q / status / page / pageSize |
| GET | `/admin/v1/users/{id}` | `users.view_sensitive` | `AdminUserDetail` |
| POST | `/admin/v1/users/{id}/invite` | `users.invite` | reason required |
| POST | `/admin/v1/users/{id}/cancel-invite` | `users.cancel_invite` | reason required |
| POST | `/admin/v1/users/{id}/suspend` | `users.suspend` | reason required |
| POST | `/admin/v1/users/{id}/unsuspend` | `users.unsuspend` | reason required |
| GET | `/admin/v1/waitlist` | `waitlist.view` | `WaitlistOverview` |
| POST | `/admin/v1/waitlist/invite` | `waitlist.invite` | `{ count }`; **backend enforces MAX_ACTIVE_PLAYERS cap** |

## A3 — Penguin / inventory / grants

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/admin/v1/users/{id}/penguin` | `penguins.view` | `PenguinInspection` with CR breakdown + loadout |
| GET | `/admin/v1/users/{id}/inventory` | `inventory.view` | `InventoryItem[]` |
| POST | `/admin/v1/users/{id}/grants` | `grants.issue` | `{ grantType, amount?, itemCode?, reason }`; only VOUCHER_COINS / COSMETIC / NON_CASH_ITEM — never CASH |

## A4 — Marketplace

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/admin/v1/catalog` | `marketplace.view` | `CatalogItem[]` |
| GET | `/admin/v1/market/rotations` | `marketplace.view` | `MarketRotation[]` |
| PUT | `/admin/v1/catalog/{code}` | `marketplace.manage` | **409 if ACTIVE and balance fields change** — versioned codes required |
| POST | `/admin/v1/market/rotations/{id}/publish` | `marketplace.manage` | DRAFT/REVIEW/SCHEDULED → SCHEDULED |

## A5 — Missions

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/admin/v1/missions` | `tasks.view` | `Mission[]` |
| GET | `/admin/v1/missions/metrics` | `tasks.view` | `MissionMetrics` |
| PUT | `/admin/v1/missions/{code}` | `tasks.manage` | reject PREP_POINTS reward > MAX_DAILY_PREP |

## A6 — Fights & night pipeline

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/admin/v1/fights` | `fights.view` | q / configVersion / riskOnly |
| GET | `/admin/v1/fights/{id}` | `fights.view` | `FightDetail` + `replayEvents[]` (server-derived explanation lines, not raw logs) |
| GET | `/admin/v1/fights/night-control` | `fights.view` | `NightControlState` |
| POST | `/admin/v1/fights/night-control` | `fights.control` | `{ action: PAUSE\|RESUME\|RETRY, jobId?, reason }` |
| POST | `/admin/v1/fights/emergency-stop` | `fights.emergency_stop` | pauses NEW_FIGHTS; reason required |

## A7 — Finance

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/admin/v1/finance/dashboard` | `finance.view` | `FinanceDashboardStats` incl. `reconciliationBalanced` |
| GET | `/admin/v1/finance/ledger` | `ledger.view` | q / page |
| GET | `/admin/v1/finance/deposits` | `deposits.view` | `DepositRecord[]` with on-chain flags |
| POST | `/admin/v1/finance/ledger/adjustments` | `ledger.adjust` | ≥ threshold requires reference + second approval |

## A8 — Withdrawals

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/admin/v1/finance/withdrawals` | `withdrawals.view` | `WithdrawalQueueItem[]` |
| POST | `/admin/v1/finance/withdrawals/{id}/approve` | `withdrawals.approve` | two-man rule: same admin cannot double-approve; state machine REQUESTED→PENDING_REVIEW→APPROVED |
| POST | `/admin/v1/finance/withdrawals/{id}/reject` | `withdrawals.approve` | `{ reasonCode, reason }`; **releases reserved coins transactionally** |

## A9 — Risk

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/admin/v1/risk/users` | `risk.view` | `RiskUserRow[]` |
| GET | `/admin/v1/risk/relationships` | `risk.view` | `RiskRelationship[]` (shared wallet/IP, referral, repeated opponent) |
| POST | `/admin/v1/risk/users/{id}/action` | `risk.act` | OBSERVE / RESTRICT_WITHDRAWAL / MANUAL_REVIEW / SUSPEND |

## A10 — Analytics

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/admin/v1/analytics` | `analytics.view` | `AnalyticsOverview` (funnel, retention, item performance with overpowered flags) |

## A11–A13 — System / Config / Emergency

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/admin/v1/system` | `system.view` | `SystemHealth` |
| GET | `/admin/v1/system/emergency` | `system.view` | `EmergencySubsystem[]` |
| POST | `/admin/v1/system/emergency/{key}` | `emergency.execute` | `{ paused, reason }` — keys: DEPOSITS, WITHDRAWALS, MARKETPLACE, NEW_FIGHTS, WAITLIST_ONLY |
| GET | `/admin/v1/configs` | `config.view` | `GameConfig[]` |
| GET | `/admin/v1/configs/flags` | `config.view` | `FeatureFlag[]` |
| POST | `/admin/v1/configs/flags/{key}/toggle` | `config.publish` | `{ enabled, reason }` |
| POST | `/admin/v1/configs/{version}/publish` | `config.publish` | DRAFT → PUBLISHED; supersedes current PUBLISHED |

## A14 — Support

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/admin/v1/users/{id}/support-notes` | `users.view` | `SupportNote[]` |
| POST | `/admin/v1/users/{id}/support-notes` | `users.view` | `{ note, escalateTo? }` |

## Admin accounts (admins console)

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/admin/v1/admins` | `admins.manage` | `AdminAccount[]` |
| POST | `/admin/v1/admins` | `admins.manage` | provision → INVITED (email passkey enrollment link); no passwords |
| POST | `/admin/v1/admins/{id}/role` | `admins.manage` | **dual approval required for SUPER_ADMIN create/demote** (`secondApproverHandle`) |
| POST | `/admin/v1/admins/{id}/deactivate` | `admins.manage` | 409 if it is the last active SUPER_ADMIN |
| POST | `/admin/v1/admins/{id}/reactivate` | `admins.manage` | DISABLED → ACTIVE |
| POST | `/admin/v1/admins/{id}/revoke-sessions` | `admins.manage` | force sign-out on next request |

## A15 — Game administration (GameForge-style tools)

Built in `apps/api/internal/httpapi/admin_game.go`, migration `000035_admin_game`. Every POST needs
a `reason` (3–2000 chars), takes an optional `reference`, needs step-up, runs in one transaction with
its `admin_audit_events` row, and returns 204 (409 when the game state no longer allows it).
Goods change only through the hideout service; coins are never touched here (grants and ledger
stay in A3/A7).

Roles added: `GAME_MASTER` (game, goods, sanctions, moderation, missions; no money, no admins, no
config publish), `SUPPORT` (sees everything game-side, changes nothing), `MODERATOR` (chat, rename,
mutes up to a week). Permissions added: `game.view`, `game.manage`, `economy.goods`,
`sanctions.view`, `sanctions.mute`, `sanctions.ban`, `moderation.view`, `moderation.act`. The matrix
is `admin.RolePermissions()`; `admin/src/lib/permissions.ts` mirrors it and `GET /admin/v1/roles`
serves it.

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/admin/v1/roles` | any admin | `{roles:[{role,permissions}], permissions}` |
| GET / POST / DELETE | `/admin/v1/auth/tours` | any admin | guided tours seen `{seen:[]}`; POST `{tour}`; DELETE resets |
| GET | `/admin/v1/game/overview` | `game.view` | city counters |
| GET | `/admin/v1/game/districts` | `game.view` | per-district rows |
| GET | `/admin/v1/game/families?q=` | `game.view` | families list |
| GET | `/admin/v1/game/families/{id}` | `game.view` | members, requests, heists, last 50 chat lines |
| POST | `/admin/v1/game/families/{id}/edit` | `game.manage` | `{name,tag,motto,open}` → `ADMIN_FAMILY_EDIT` |
| POST | `/admin/v1/game/families/{id}/kick` | `game.manage` | `{userId}` (not the boss) → `ADMIN_FAMILY_KICK` |
| POST | `/admin/v1/game/families/{id}/boss` | `game.manage` | `{userId}`; old boss → underboss → `ADMIN_FAMILY_BOSS` |
| GET | `/admin/v1/game/bounties?status=` | `game.view` | |
| POST | `/admin/v1/game/bounties/{id}/cancel` | `game.manage` | refunds goods to poster → `ADMIN_BOUNTY_CANCEL` |
| GET | `/admin/v1/game/heists?status=all` | `game.view` | |
| POST | `/admin/v1/game/heists/{id}/cancel` | `game.manage` | → `ADMIN_HEIST_CANCEL` |
| GET | `/admin/v1/game/jail` | `game.view` | |
| GET | `/admin/v1/game/season` | `game.view` | dates, pass holders, top 20 |
| GET | `/admin/v1/users/{id}/game` | `game.view` | hideouts, goods, builds, family, crime, VIP, streak |
| POST | `/admin/v1/users/{id}/goods` | `economy.goods` | `{goods:{fish:±n,…}}`, \|n\| ≤ 1,000,000 → `ADMIN_GOODS_ADJUST` |
| POST | `/admin/v1/users/{id}/finish-build` | `game.manage` | → `ADMIN_FINISH_BUILD` |
| POST | `/admin/v1/users/{id}/jail/release` | `game.manage` | → `ADMIN_JAIL_RELEASE` |
| POST | `/admin/v1/users/{id}/heat/reset` | `game.manage` | → `ADMIN_HEAT_RESET` |
| POST | `/admin/v1/users/{id}/rename` | `moderation.act` | `{username}` → `ADMIN_RENAME_PLAYER` |
| GET | `/admin/v1/moderation/messages?channel=&q=&user=&limit=` | `moderation.view` | dm, district, family chat |
| POST | `/admin/v1/moderation/messages/{channel}/{id}/remove` | `moderation.act` | deletes the row; audit keeps the text → `ADMIN_REMOVE_MESSAGE` |
| GET | `/admin/v1/sanctions?active=1` | `sanctions.view` | |
| GET | `/admin/v1/users/{id}/sanctions` | `sanctions.view` | |
| POST | `/admin/v1/users/{id}/sanctions` | `sanctions.mute` / `sanctions.ban` | `{kind:MUTE\|BAN, hours (0 = forever, ≤ 8760), publicNote}` → 201 `{id,until}`; mutes over 168h, forever and BAN need `sanctions.ban`; BAN signs the player out → `ADMIN_MUTE_PLAYER` / `ADMIN_BAN_PLAYER` |
| POST | `/admin/v1/sanctions/{id}/lift` | same as above | → `ADMIN_UNMUTE_PLAYER` / `ADMIN_UNBAN_PLAYER` |

Player side: a live BAN makes every player request return 403 `ACCOUNT_BANNED` and keeps the
player out of the night fight; a live MUTE makes DM, district and family chat posts return 403
`MUTED`. Notification kinds: `admin_gift`, `muted`, `renamed_by_admin`, `family_kicked_admin`.

`GET /admin/v1/audit` also takes `q` (search reason, action, target, admin), `targetId` and
`adminId`, and returns each row's `metadata`.

## Shared types

All request/response payloads are defined in `admin/src/lib/types.ts` and
`admin/src/lib/types-ext.ts` (the frontend already consumes them). Use those files
as the authoritative schema; mirror them in the Go backend and, once stable,
publish an `openapi.yaml` extension under `packages/contracts/`.

