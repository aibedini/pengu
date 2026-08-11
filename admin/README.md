# Penguin World — Admin Console

Secure operations console for Penguin World (`admin.*` surface, desktop-first).
Stack: Next.js (App Router) · TypeScript · Tailwind · shadcn/ui · TanStack Table · React Hook Form · Zod.

```bash
pnpm install
pnpm dev      # http://localhost:3000 → redirects to /login (mock passkey)
```

## Status

Built so far (per the master plan):

- **A0 (frontend stubs)** — mock passkey login, session context, RBAC permission matrix
  (`src/lib/permissions.ts`), permission-gated pages/nav, `ReasonDialog` sensitive-action
  pattern (reason required → audit event), audit log view.
- **A1** — Command Center: health stats, midnight fight pipeline widget, alerts.
- **A2** — player search (ID/username/wallet/referral), user detail with permission-controlled
  sensitive fields, waitlist dashboard with capacity-enforced invite batches.
- **A3** — penguin inspection (stats, CR breakdown, loadout) + inventory + audited grants.
- **A4** — marketplace catalog (versioned items, immutable-ACTIVE rule) + rotation publishing.
- **A5** — mission/task manager with prep-point safe ranges + metrics.
- **A6** — fight explorer, fight detail + replay events, night pipeline pause/resume/retry/emergency-stop.
- **A7** — finance dashboard, double-entry ledger explorer, deposits + ledger adjustments (two-man rule ≥ threshold).
- **A8** — withdrawal queue with two-man approval workflow and rejection reason codes.
- **A9** — risk dashboard: scored users, relationship graph, risk actions.
- **A10** — analytics (funnel, retention, item performance, overpowered flags).
- **A11** — system health (API/DB/worker/nightly job/backup/RPC).
- **A12** — game config drafts + publish workflow (supersedes current), feature-flag toggles.
- **A13** — emergency controls (pause deposits/withdrawals/marketplace/new fights, waitlist-only mode).
- **A14** — support notes with FINANCE/RISK escalation on user detail.
- **Admins** — account provisioning (passkey), role management with dual approval for SUPER_ADMIN
  escalation/demotion, session revocation, deactivate/reactivate.

## Backend status

The Go API now implements the `/admin/v1/*` surface described in
[`CODEX-BACKEND-SPEC.md`](./CODEX-BACKEND-SPEC.md), including WebAuthn-only admin
authentication, server-side RBAC, step-up checks, append-only audit events,
idempotent financial mutations, double-entry ledger operations, and two-person
approval rules. Migration `000008_admin_console` creates the required schema.

**Frontend auth is wired to the real backend.** `src/lib/auth.ts` + `src/lib/webauthn.ts`
run the full passkey ceremony (challenge → `navigator.credentials` → verify),
`src/lib/session.tsx` resumes/revokes the HttpOnly session cookie, the login page
has a first-time "Enroll passkey" tab, and `next.config.ts` proxies `/admin/v1/*`
to the API (same-origin, no CORS). The remaining data pages still use the mock
adapter; to connect them, replace the internals of `src/lib/mock/api.ts` and
`src/lib/mock/api-ext.ts` with same-origin `fetch('/admin/v1/...')` calls (keep
`credentials: 'include'`). Sensitive-action endpoints requiring step-up return
`STEP_UP_REQUIRED`; the step-up re-auth dialog is the next frontend step.

For first-time enrollment, configure `ADMIN_BOOTSTRAP_HANDLE`,
`ADMIN_BOOTSTRAP_DISPLAY_NAME`, and a one-time `ADMIN_BOOTSTRAP_TOKEN`, then use
the "Enroll passkey" tab with the token. Remove the bootstrap token from the
environment as soon as the first passkey has been registered.

## API contract

Pages never import mock data directly. All data flows through `src/lib/mock/api.ts` and
`src/lib/mock/api-ext.ts`, whose functions map 1:1 to future endpoints. The complete
endpoint-by-endpoint contract with permissions and invariants is in
**[`CODEX-BACKEND-SPEC.md`](./CODEX-BACKEND-SPEC.md)**. The Go handlers implement this
contract; the mock functions remain the frontend-side adapter until integration.

| Function | Endpoint |
| --- | --- |
| `getDashboard` | `GET /admin/v1/dashboard` |
| `searchUsers` / `getUser` | `GET /admin/v1/users`, `GET /admin/v1/users/{id}` |
| `inviteUser` / `cancelInvite` / `suspendUser` / `unsuspendUser` | `POST /admin/v1/users/{id}/...` |
| `getWaitlistOverview` / `inviteWaitlistBatch` | `GET /admin/v1/waitlist`, `POST /admin/v1/waitlist/invite` |
| `getAuditLog` | `GET /admin/v1/audit` |

Types in `src/lib/types.ts` and `src/lib/types-ext.ts` remain the shared frontend
contract.

Every mutating request body includes `{ reason, reference? }` and the backend must
re-check authorization, enforce capacity caps, and write the audit event
transactionally — the frontend gates are UX only.

## Deployment

The console ships as its own container in the existing stack:

- `deploy/Dockerfile.admin` — standalone Next.js build (pnpm), runs on port **3001**.
- `deploy/docker-compose.yml` — `admin` service (depends on `api`).
- `deploy/Caddyfile` — `admin.{$ADMIN_DOMAIN:localhost}` site; `/admin/v1/*` is routed
  straight to the API (never cached), everything else to the admin app.

Production checklist:

1. Point DNS `admin.your-domain` at the host; set `ADMIN_DOMAIN=your-domain` for Caddy
   (automatic HTTPS via Let's Encrypt).
2. Set WebAuthn RPs in `.env`: `ADMIN_WEBAUTHN_RP_ID=admin.your-domain` and
   `ADMIN_WEBAUTHN_ORIGINS=https://admin.your-domain`.
3. Set a strong `ADMIN_SESSION_SECRET` and leave `ADMIN_BOOTSTRAP_*` empty once the
   first admin is enrolled.
4. `docker compose -f deploy/docker-compose.yml up -d --build` (migrate runs first).

## Security notes (frontend side)

- No player session is ever accepted; admin auth uses a separate WebAuthn-only surface and cookie.
- No "edit balance", "set winner", or "delete history" UI exists anywhere, by design.
