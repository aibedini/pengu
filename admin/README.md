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
- **A3–A14** — placeholder pages wired into nav with the planned scope documented.

## Mock API contract (handoff to backend / Codex)

Pages never import mock data directly. All data flows through `src/lib/mock/api.ts`,
whose functions map 1:1 to future endpoints:

| Function | Endpoint |
| --- | --- |
| `getDashboard` | `GET /admin/v1/dashboard` |
| `searchUsers` / `getUser` | `GET /admin/v1/users`, `GET /admin/v1/users/{id}` |
| `inviteUser` / `cancelInvite` / `suspendUser` / `unsuspendUser` | `POST /admin/v1/users/{id}/...` |
| `getWaitlistOverview` / `inviteWaitlistBatch` | `GET /admin/v1/waitlist`, `POST /admin/v1/waitlist/invite` |
| `getAuditLog` | `GET /admin/v1/audit` |

To go live: replace the internals of `src/lib/mock/api.ts` with `fetch('/admin/v1/...')`
calls, replace `src/lib/session.tsx` with the real WebAuthn flow, and delete
`src/lib/mock/data.ts`. Types in `src/lib/types.ts` are the shared contract.

Every mutating request body includes `{ reason, reference? }` and the backend must
re-check authorization, enforce capacity caps, and write the audit event
transactionally — the frontend gates are UX only.

## Security notes (frontend side)

- No player session is ever accepted; admin auth is a separate surface (mocked until backend lands).
- No "edit balance", "set winner", or "delete history" UI exists anywhere, by design.
- Role switcher in the topbar is a dev-only RBAC preview; remove when real auth lands.
