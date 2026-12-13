import type { AdminRole, SensitiveActionPayload } from "../types";
import type { GameEventRow, NewGameEvent } from "../types-ext";
import type { AdminAccount, AnalyticsOverview, CatalogItem, DepositRecord, EmergencySubsystem, FeatureFlag, FightDetail, FightListItem, FinanceDashboardStats, GameConfig, GrantRequest, InventoryItem, LedgerEntry, MarketRotation, Mission, MissionMetrics, NightControlState, PenguinInspection, ProvisionAdminRequest, RetentionReport, RiskFlag, RiskRelationship, RiskUserRow, RoleChangeRequest, SupportNote, SystemHealth, WithdrawalQueueItem, WithdrawalRejectReason } from "../types-ext";
import { adminRequest, idempotencyKey, json, queryString } from "../admin-api";

type AdminRef = { adminId: string; displayName: string };
const enc = encodeURIComponent;
const get = <T>(path: string) => adminRequest<T>(path);
const mutate = <T = void>(path: string, method: string, body: unknown, headers?: HeadersInit) => adminRequest<T>(path, json(method, body, headers));

export const getPenguin = (id: string) => get<PenguinInspection>(`/admin/v1/users/${enc(id)}/penguin`);
export const getUserInventory = (id: string) => get<InventoryItem[]>(`/admin/v1/users/${enc(id)}/inventory`);
export const issueGrant = (id: string, _a: AdminRef, req: GrantRequest) => mutate(`/admin/v1/users/${enc(id)}/grants`, "POST", req);
export const getCatalog = () => get<CatalogItem[]>("/admin/v1/catalog");
export const getRotations = () => get<MarketRotation[]>("/admin/v1/market/rotations");
export const saveCatalogItem = (item: CatalogItem, _a: AdminRef, payload: SensitiveActionPayload) => mutate(`/admin/v1/catalog/${enc(item.code)}`, "PUT", { ...item, ...payload });
export const publishRotation = (id: string, _a: AdminRef, payload: SensitiveActionPayload) => mutate(`/admin/v1/market/rotations/${enc(id)}/publish`, "POST", payload);
export const getMissions = () => get<Mission[]>("/admin/v1/missions");
export const getMissionMetrics = () => get<MissionMetrics>("/admin/v1/missions/metrics");
export const getGameEvents = () => get<GameEventRow[]>("/admin/v1/events");
export const createGameEvent = (ev: NewGameEvent, _a: AdminRef, payload: SensitiveActionPayload) => mutate<{ id: string }>("/admin/v1/events", "POST", { ...ev, ...payload });
export const cancelGameEvent = (id: string, _a: AdminRef, payload: SensitiveActionPayload) => mutate(`/admin/v1/events/${enc(id)}/cancel`, "POST", payload);
export const saveMission = (mission: Mission, _a: AdminRef, payload: SensitiveActionPayload) => mutate(`/admin/v1/missions/${enc(mission.code)}`, "PUT", { ...mission, ...payload });

export interface FightSearchParams { q?: string; configVersion?: string; riskOnly?: boolean }
export const searchFights = (params: FightSearchParams) => get<FightListItem[]>(`/admin/v1/fights${queryString({ ...params })}`);
export const getFight = (id: string) => get<FightDetail>(`/admin/v1/fights/${enc(id)}`);
export const getNightControl = () => get<NightControlState>("/admin/v1/fights/night-control");
export const nightControl = (action: "PAUSE" | "RESUME" | "RETRY", jobId: string | null, _a: AdminRef, payload: SensitiveActionPayload) => mutate("/admin/v1/fights/night-control", "POST", { action, jobId, ...payload });
export const emergencyStopFights = (_a: AdminRef, payload: SensitiveActionPayload) => mutate("/admin/v1/fights/emergency-stop", "POST", payload);

export const getFinanceDashboard = () => get<FinanceDashboardStats>("/admin/v1/finance/dashboard");
export const searchLedger = (params: { q?: string }) =>
  adminRequest<{ items: LedgerEntry[] }>(`/admin/v1/finance/ledger${queryString(params)}`).then((p) => p.items);
export const getDeposits = () => get<DepositRecord[]>("/admin/v1/finance/deposits");
export const createLedgerAdjustment = (input: { debitAccount: string; creditAccount: string; amount: number; reason: string }, _a: AdminRef, payload: SensitiveActionPayload) => mutate<LedgerEntry>("/admin/v1/finance/ledger/adjustments", "POST", { ...input, ...payload }, { "Idempotency-Key": idempotencyKey("ledger") });
export const getWithdrawalQueue = () => get<WithdrawalQueueItem[]>("/admin/v1/finance/withdrawals");
export const approveWithdrawal = (id: string, _a: AdminRef, payload: SensitiveActionPayload) => mutate(`/admin/v1/finance/withdrawals/${enc(id)}/approve`, "POST", payload, { "Idempotency-Key": idempotencyKey("withdrawal") });
export const rejectWithdrawal = (id: string, reasonCode: WithdrawalRejectReason, _a: AdminRef, payload: SensitiveActionPayload) => mutate(`/admin/v1/finance/withdrawals/${enc(id)}/reject`, "POST", { reasonCode, ...payload }, { "Idempotency-Key": idempotencyKey("withdrawal") });

export const getRiskUsers = () => get<RiskUserRow[]>("/admin/v1/risk/users");
export const getRiskRelationships = () => get<RiskRelationship[]>("/admin/v1/risk/relationships");
export const setRiskAction = (id: string, action: RiskUserRow["action"], _a: AdminRef, payload: SensitiveActionPayload) => mutate(`/admin/v1/risk/users/${enc(id)}/action`, "POST", { action, ...payload });
export const getAnalytics = () => get<AnalyticsOverview>("/admin/v1/analytics");
export const getRetention = () => get<RetentionReport>("/admin/v1/analytics/retention");
export const getSystemHealth = () => get<SystemHealth>("/admin/v1/system");
export const getConfigs = () => get<GameConfig[]>("/admin/v1/configs");
export const getFeatureFlags = () => get<FeatureFlag[]>("/admin/v1/configs/flags");
export const toggleFeatureFlag = (key: string, enabled: boolean, _a: AdminRef, payload: SensitiveActionPayload) => mutate(`/admin/v1/configs/flags/${enc(key)}/toggle`, "POST", { enabled, ...payload });
export const publishConfig = (version: string, _a: AdminRef, payload: SensitiveActionPayload) => mutate(`/admin/v1/configs/${enc(version)}/publish`, "POST", payload);
export const getEmergencyState = () => get<EmergencySubsystem[]>("/admin/v1/system/emergency");
export const setEmergencyPause = (key: EmergencySubsystem["key"], paused: boolean, _a: AdminRef, payload: SensitiveActionPayload) => mutate(`/admin/v1/system/emergency/${enc(key)}`, "POST", { paused, ...payload });
export const getSupportNotes = (id: string) => get<SupportNote[]>(`/admin/v1/users/${enc(id)}/support-notes`);
export const addSupportNote = (id: string, note: string, escalateTo: "FINANCE" | "RISK" | null, _a: AdminRef) => mutate<SupportNote>(`/admin/v1/users/${enc(id)}/support-notes`, "POST", { note, escalateTo });

export const getAdminAccounts = () => get<AdminAccount[]>("/admin/v1/admins");
export interface ProvisionAdminResponse {
  adminId: string;
  status: string;
  enrollmentToken: string;
  enrollmentExpiresAt: string;
}
export const provisionAdmin = (req: ProvisionAdminRequest, _a: AdminRef) =>
  mutate<ProvisionAdminResponse>("/admin/v1/admins", "POST", req);
export const changeAdminRole = (id: string, newRole: AdminRole, _a: AdminRef, payload: RoleChangeRequest) => mutate(`/admin/v1/admins/${enc(id)}/role`, "POST", { ...payload, newRole });
export const deactivateAdmin = (id: string, _a: AdminRef, payload: SensitiveActionPayload) => mutate(`/admin/v1/admins/${enc(id)}/deactivate`, "POST", payload);
export const revokeAdminSessions = (id: string, _a: AdminRef, payload: SensitiveActionPayload) => mutate(`/admin/v1/admins/${enc(id)}/revoke-sessions`, "POST", payload);
export const reactivateAdmin = (id: string, _a: AdminRef, payload: SensitiveActionPayload) => mutate(`/admin/v1/admins/${enc(id)}/reactivate`, "POST", payload);
export const getRiskFlags = (openOnly: boolean) => get<RiskFlag[] | null>(`/admin/v1/risk/flags${queryString({ open: openOnly ? "1" : undefined, limit: 200 })}`).then((r) => r ?? []);
export const resolveRiskFlag = (id: number, resolution: "CLEARED" | "ACTIONED", payload: SensitiveActionPayload) => mutate(`/admin/v1/risk/flags/${id}/resolve`, "POST", { resolution, ...payload });
