import type { AdminSession, AdminUserDetail, AdminUserSummary, AuditEvent, DashboardStats, SensitiveActionPayload, UserStatus, WaitlistOverview } from "../types";
import { adminRequest, json, queryString } from "../admin-api";

export interface UserSearchParams { q?: string; status?: UserStatus | "ALL"; page?: number; pageSize?: number }
export interface Paged<T> { items: T[]; total: number; page: number; pageSize: number }
type AdminRef = Pick<AdminSession, "adminId" | "displayName">;

export const getDashboard = () => adminRequest<DashboardStats>("/admin/v1/dashboard");
export const searchUsers = (params: UserSearchParams) => adminRequest<Paged<AdminUserSummary>>(`/admin/v1/users${queryString({ ...params })}`);
export const getUser = (id: string) => adminRequest<AdminUserDetail>(`/admin/v1/users/${encodeURIComponent(id)}`);

function userAction(id: string, action: string, _admin: AdminRef, payload: SensitiveActionPayload) {
  return adminRequest<void>(`/admin/v1/users/${encodeURIComponent(id)}/${action}`, json("POST", payload));
}
export const inviteUser = (id: string, admin: AdminRef, payload: SensitiveActionPayload) => userAction(id, "invite", admin, payload);
export const cancelInvite = (id: string, admin: AdminRef, payload: SensitiveActionPayload) => userAction(id, "cancel-invite", admin, payload);
export const suspendUser = (id: string, admin: AdminRef, payload: SensitiveActionPayload) => userAction(id, "suspend", admin, payload);
export const unsuspendUser = (id: string, admin: AdminRef, payload: SensitiveActionPayload) => userAction(id, "unsuspend", admin, payload);
export const getWaitlistOverview = () => adminRequest<WaitlistOverview>("/admin/v1/waitlist");
export const inviteWaitlistBatch = (count: number, _admin: AdminRef, payload: SensitiveActionPayload) =>
  adminRequest<{ invited: number; skipped: number }>("/admin/v1/waitlist/invite", json("POST", { count, ...payload }));
export const getAuditLog = (filter: { q?: string; targetId?: string; adminId?: string } = {}) =>
  adminRequest<{ items: AuditEvent[] }>(`/admin/v1/audit${queryString(filter)}`).then((p) => p.items ?? []);
