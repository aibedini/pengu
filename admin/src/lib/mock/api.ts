import type {
  AdminSession,
  AdminUserDetail,
  AdminUserSummary,
  DashboardStats,
  SensitiveActionPayload,
  UserStatus,
  WaitlistOverview,
} from "../types";
import { ApiError, delay, recordAudit } from "./client";
import {
  MOCK_AUDIT,
  MOCK_DASHBOARD,
  MOCK_USERS,
  MOCK_WAITLIST,
  getUserDetail,
} from "./data";
import { getLocalAuditLog } from "./client";

/**
 * Mock /admin/v1/ endpoints. Function names map to routes, e.g.
 *   getDashboard      → GET    /admin/v1/dashboard
 *   searchUsers       → GET    /admin/v1/users?q=
 *   suspendUser       → POST   /admin/v1/users/{id}/suspend
 *   inviteWaitlist    → POST   /admin/v1/waitlist/invite
 */

// --- A1 Dashboard ----------------------------------------------------------

export async function getDashboard(): Promise<DashboardStats> {
  return delay(MOCK_DASHBOARD);
}

// --- A2 Users ---------------------------------------------------------------

export interface UserSearchParams {
  q?: string;
  status?: UserStatus | "ALL";
  page?: number;
  pageSize?: number;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export async function searchUsers(params: UserSearchParams): Promise<Paged<AdminUserSummary>> {
  const { q = "", status = "ALL", page = 1, pageSize = 20 } = params;
  const needle = q.trim().toLowerCase();
  let items = MOCK_USERS.filter((u) => {
    if (status !== "ALL" && u.status !== status) return false;
    if (!needle) return true;
    return (
      u.id.toLowerCase().includes(needle) ||
      u.username.toLowerCase().includes(needle) ||
      u.referralCode.toLowerCase().includes(needle) ||
      (u.walletAddress?.toLowerCase().includes(needle) ?? false)
    );
  });
  items = [...items].sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
  const total = items.length;
  const start = (page - 1) * pageSize;
  return delay({ items: items.slice(start, start + pageSize), total, page, pageSize });
}

export async function getUser(id: string): Promise<AdminUserDetail> {
  const detail = getUserDetail(id);
  if (!detail) throw new ApiError(404, `User ${id} not found`);
  return delay(detail);
}

async function transitionUser(
  id: string,
  next: UserStatus,
  action: string,
  admin: Pick<AdminSession, "adminId" | "displayName">,
  payload: SensitiveActionPayload,
): Promise<void> {
  const user = MOCK_USERS.find((u) => u.id === id);
  if (!user) throw new ApiError(404, `User ${id} not found`);
  recordAudit({
    adminId: admin.adminId,
    adminName: admin.displayName,
    action,
    targetType: "user",
    targetId: id,
    payload,
  });
  user.status = next;
  return delay(undefined);
}

export const inviteUser = (id: string, admin: Pick<AdminSession, "adminId" | "displayName">, payload: SensitiveActionPayload) =>
  transitionUser(id, "INVITED", "ADMIN_INVITE_USER", admin, payload);

export const cancelInvite = (id: string, admin: Pick<AdminSession, "adminId" | "displayName">, payload: SensitiveActionPayload) =>
  transitionUser(id, "WAITLISTED", "ADMIN_CANCEL_INVITE", admin, payload);

export const suspendUser = (id: string, admin: Pick<AdminSession, "adminId" | "displayName">, payload: SensitiveActionPayload) =>
  transitionUser(id, "SUSPENDED", "ADMIN_SUSPEND_USER", admin, payload);

export const unsuspendUser = (id: string, admin: Pick<AdminSession, "adminId" | "displayName">, payload: SensitiveActionPayload) =>
  transitionUser(id, "ACTIVE", "ADMIN_UNSUSPEND_USER", admin, payload);

// --- A2 Waitlist ------------------------------------------------------------

const CAPACITY = { maxActivePlayers: 1000, inviteExpiryHours: 48 };
let activePlayerCount = MOCK_DASHBOARD.activePlayers;

export async function getWaitlistOverview(): Promise<WaitlistOverview> {
  const waiting = MOCK_WAITLIST.filter((w) => w.status === "WAITING");
  return delay({
    totalWaiting: waiting.length,
    oldestSignupAt: waiting[waiting.length - 1]?.signedUpAt ?? null,
    invitationsAvailable: Math.max(0, CAPACITY.maxActivePlayers - activePlayerCount),
    activePlayerCount,
    maxActivePlayers: CAPACITY.maxActivePlayers,
    inviteExpiryHours: CAPACITY.inviteExpiryHours,
    entries: [...MOCK_WAITLIST],
  });
}

export async function inviteWaitlistBatch(
  count: number,
  admin: Pick<AdminSession, "adminId" | "displayName">,
  payload: SensitiveActionPayload,
): Promise<{ invited: number; skipped: number }> {
  // Backend-enforced capacity: even SUPER_ADMIN cannot exceed the cap here;
  // raising the cap is a separate, audited configuration action (A12).
  const capacityLeft = Math.max(0, CAPACITY.maxActivePlayers - activePlayerCount);
  const waiting = MOCK_WAITLIST.filter((w) => w.status === "WAITING");
  const batch = waiting.slice(0, Math.min(count, capacityLeft));
  const expires = new Date(Date.now() + CAPACITY.inviteExpiryHours * 3_600_000).toISOString();
  for (const entry of batch) {
    entry.status = "INVITED";
    entry.invitedAt = new Date().toISOString();
    entry.inviteExpiresAt = expires;
  }
  recordAudit({
    adminId: admin.adminId,
    adminName: admin.displayName,
    action: "ADMIN_INVITE_WAITLIST",
    targetType: "waitlist",
    targetId: `batch:${batch.length}`,
    payload,
  });
  return delay({ invited: batch.length, skipped: count - batch.length });
}

// --- Audit ------------------------------------------------------------------

export async function getAuditLog() {
  return delay([...getLocalAuditLog(), ...MOCK_AUDIT]);
}
