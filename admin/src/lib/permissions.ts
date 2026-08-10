import type { AdminRole } from "./types";

/**
 * RBAC permission matrix — frontend mirror of backend authorization.
 * The backend is authoritative; this only drives UI visibility/disabled states.
 * Backend must re-check every permission on every request.
 */
export const PERMISSIONS = [
  "dashboard.view",
  "users.view",
  "users.view_sensitive", // email, wallet, financial history
  "users.invite",
  "users.cancel_invite",
  "users.suspend",
  "users.unsuspend",
  "waitlist.view",
  "waitlist.invite",
  "penguins.view",
  "inventory.view",
  "grants.issue",
  "marketplace.view",
  "marketplace.manage",
  "tasks.view",
  "tasks.manage",
  "fights.view",
  "fights.control", // pause/resume/retry nightly pipeline
  "fights.emergency_stop",
  "finance.view",
  "deposits.view",
  "ledger.view",
  "ledger.adjust",
  "withdrawals.view",
  "withdrawals.approve",
  "risk.view",
  "risk.act",
  "analytics.view",
  "system.view",
  "config.view",
  "config.publish",
  "emergency.execute",
  "audit.view",
  "admins.manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ALL: readonly Permission[] = PERMISSIONS;

const READ_ONLY_SET: Permission[] = [
  "dashboard.view",
  "users.view",
  "waitlist.view",
  "penguins.view",
  "inventory.view",
  "marketplace.view",
  "tasks.view",
  "fights.view",
  "finance.view",
  "deposits.view",
  "ledger.view",
  "withdrawals.view",
  "risk.view",
  "analytics.view",
  "system.view",
  "config.view",
  "audit.view",
];

export const ROLE_PERMISSIONS: Record<AdminRole, readonly Permission[]> = {
  SUPER_ADMIN: ALL,
  OPERATIONS_ADMIN: [
    "dashboard.view",
    "users.view",
    "users.view_sensitive",
    "users.invite",
    "users.cancel_invite",
    "users.suspend",
    "users.unsuspend",
    "waitlist.view",
    "waitlist.invite",
    "penguins.view",
    "inventory.view",
    "grants.issue",
    "marketplace.view",
    "tasks.view",
    "fights.view",
    "fights.control",
    "fights.emergency_stop",
    "analytics.view",
    "system.view",
    "config.view",
    "audit.view",
    // explicitly NO: withdrawals.approve, ledger.adjust, config.publish, admins.manage
  ],
  FINANCE_ADMIN: [
    "dashboard.view",
    "users.view",
    "users.view_sensitive",
    "finance.view",
    "deposits.view",
    "ledger.view",
    "ledger.adjust",
    "withdrawals.view",
    "withdrawals.approve",
    "analytics.view",
    "audit.view",
    // explicitly NO: fights.control, marketplace.manage, users.suspend
  ],
  RISK_ADMIN: [
    "dashboard.view",
    "users.view",
    "users.view_sensitive",
    "users.suspend",
    "users.unsuspend",
    "waitlist.view",
    "fights.view",
    "risk.view",
    "risk.act",
    "analytics.view",
    "audit.view",
    // explicitly NO: ledger.*, withdrawals.approve
  ],
  CONTENT_ADMIN: [
    "dashboard.view",
    "users.view",
    "penguins.view",
    "inventory.view",
    "marketplace.view",
    "marketplace.manage",
    "tasks.view",
    "tasks.manage",
    "fights.view",
    "analytics.view",
    "config.view",
    "audit.view",
    // explicitly NO: finance.view sensitive data, users.suspend
  ],
  READ_ONLY: READ_ONLY_SET,
};

export function hasPermission(role: AdminRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export const ROLE_LABELS: Record<AdminRole, string> = {
  SUPER_ADMIN: "Super Admin",
  OPERATIONS_ADMIN: "Operations",
  FINANCE_ADMIN: "Finance",
  RISK_ADMIN: "Risk",
  CONTENT_ADMIN: "Content",
  READ_ONLY: "Read Only",
};
