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

## Shared types

All request/response payloads are defined in `admin/src/lib/types.ts` and
`admin/src/lib/types-ext.ts` (the frontend already consumes them). Use those files
as the authoritative schema; mirror them in the Go backend and, once stable,
publish an `openapi.yaml` extension under `packages/contracts/`.

