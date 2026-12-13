// Game administration API (/admin/v1/game/*, sanctions, moderation, roles, tours).
// The Go handlers live in apps/api/internal/httpapi/admin_game.go.
import type { AdminRole, SensitiveActionPayload } from "./types";
import { adminRequest, json, queryString } from "./admin-api";

const enc = encodeURIComponent;
const post = <T = void>(path: string, body: unknown) => adminRequest<T>(path, json("POST", body));
const items = <T>(path: string) => adminRequest<{ items: T[] | null }>(path).then((r) => r.items ?? []);

export type Good = "fish" | "ice" | "pearls" | "contraband" | "arms";
export const GOODS: Good[] = ["fish", "ice", "pearls", "contraband", "arms"];

export interface GameOverview {
  players: number;
  activeToday: number;
  hideouts: number;
  families: number;
  familyMembers: number;
  jailedNow: number;
  openBounties: number;
  openBountyFish: number;
  activeHeists: number;
  runningBuilds: number;
  liveEvents: number;
  bannedNow: number;
  mutedNow: number;
  messagesToday: number;
  vipActive: number;
  season: number;
  passPremium: number;
  fishInHideouts: number;
}

export interface DistrictRow {
  id: number;
  name: string;
  racket: "ice" | "pearls" | "contraband" | "arms";
  worksLevel: number;
  hideouts: number;
  homes: number;
  families: number;
  chatToday: number;
}

export interface FamilyRow {
  id: string;
  name: string;
  tag: string;
  districtId: number;
  district: string;
  open: boolean;
  motto: string;
  createdAt: string;
  members: number;
  boss: string | null;
  heist: "PLANNING" | "RUNNING" | null;
}

export interface FamilyMember {
  userId: string;
  username: string;
  role: "BOSS" | "UNDERBOSS" | "MEMBER";
  joinedAt: string;
  level: number;
}

export interface HeistRow {
  id: string;
  familyId?: string;
  family?: string;
  tag?: string;
  kind: string;
  status: "PLANNING" | "RUNNING" | "DONE" | "CANCELLED";
  createdAt: string;
  startedAt?: string | null;
  endsAt: string | null;
  chance: number | null;
  success: boolean | null;
  loot: Record<string, number> | null;
  crew: number | { username: string; role: string; power: number }[];
}

export interface ChatLine {
  id: number;
  sender: string | null;
  senderId: string | null;
  body: string;
  createdAt: string;
}

export interface FamilyDetail extends Omit<FamilyRow, "members" | "boss" | "heist"> {
  members: FamilyMember[];
  requests: number;
  heists: HeistRow[];
  chat: ChatLine[];
}

export interface BountyRow {
  id: string;
  placerId: string;
  placer: string;
  targetId: string;
  target: string;
  fish: number;
  status: "OPEN" | "CLAIMED" | "EXPIRED";
  hunter: string | null;
  paidFish: number;
  createdAt: string;
  expiresAt: string;
  closedAt: string | null;
}

export interface JailRow {
  userId: string;
  username: string;
  jailUntil: string;
  jailCount: number;
  heat: number;
}

export interface SeasonInfo {
  season: number;
  startsOn: string;
  endsOn: string;
  players: number;
  premium: number;
  pointsToday: number;
  top: { username: string; userId: string; points: number; premium: boolean }[];
}

export interface PlayerHideout {
  id: string;
  name: string;
  district: string;
  districtId: number;
  isHome: boolean;
  stockAt: string;
  stock: Record<Good, number>;
  buildings: { slot: number; building: string; level: number }[];
  build: { id: string; building: string; targetLevel: number; startedAt: string; finishesAt: string } | null;
}

export interface PlayerGame {
  userId: string;
  username: string;
  hideouts: PlayerHideout[];
  crime: { energy: number; heat: number; jailUntil: string | null; jailCount: number } | null;
  family: { id: string; name: string; tag: string; role: FamilyMember["role"] } | null;
  bountyOnThem: number;
  bountiesPlaced: number;
  vipUntil: string | null;
  streak: { current: number; best: number } | null;
  achievements: number;
  friends: number;
  muted: boolean;
  banned: boolean;
}

export type SanctionKind = "BAN" | "MUTE";

export interface Sanction {
  id: string;
  userId: string;
  username: string;
  kind: SanctionKind;
  reason: string;
  publicNote: string;
  adminName: string;
  createdAt: string;
  until: string | null;
  liftedAt: string | null;
  liftedBy: string | null;
  liftReason: string | null;
  active: boolean;
}

export type Channel = "dm" | "district" | "family";

export interface ModerationMessage {
  channel: Channel;
  id: number;
  senderId: string | null;
  sender: string | null;
  to: string;
  body: string;
  createdAt: string;
}

export interface RoleMatrix {
  roles: { role: AdminRole; permissions: string[] }[];
  permissions: string[];
}

// ---- reads ----
export const getGameOverview = () => adminRequest<GameOverview>("/admin/v1/game/overview");
export const getDistricts = () => items<DistrictRow>("/admin/v1/game/districts");
export const getFamilies = (q = "") => items<FamilyRow>(`/admin/v1/game/families${queryString({ q })}`);
export const getFamily = (id: string) => adminRequest<FamilyDetail>(`/admin/v1/game/families/${enc(id)}`);
export const getBounties = (status: "OPEN" | "ALL" = "OPEN") => items<BountyRow>(`/admin/v1/game/bounties?status=${status}`);
export const getHeists = (all = false) => items<HeistRow>(`/admin/v1/game/heists${all ? "?status=all" : ""}`);
export const getJail = () => items<JailRow>("/admin/v1/game/jail");
export const getSeason = () => adminRequest<SeasonInfo>("/admin/v1/game/season");
export const getPlayerGame = (id: string) => adminRequest<PlayerGame>(`/admin/v1/users/${enc(id)}/game`);
export const getSanctions = (activeOnly: boolean) => items<Sanction>(`/admin/v1/sanctions${activeOnly ? "?active=1" : ""}`);
export const getUserSanctions = (id: string) => items<Sanction>(`/admin/v1/users/${enc(id)}/sanctions`);
export const getMessages = (p: { channel?: "all" | Channel; q?: string; user?: string }) =>
  items<ModerationMessage>(`/admin/v1/moderation/messages${queryString({ ...p })}`);
export const getRoleMatrix = () => adminRequest<RoleMatrix>("/admin/v1/roles");

// ---- actions (every one needs a reason; the server writes the audit row) ----
export const editFamily = (id: string, change: { name?: string; tag?: string; motto?: string; open?: boolean }, p: SensitiveActionPayload) =>
  post(`/admin/v1/game/families/${enc(id)}/edit`, { ...change, ...p });
export const kickFromFamily = (id: string, userId: string, p: SensitiveActionPayload) => post(`/admin/v1/game/families/${enc(id)}/kick`, { userId, ...p });
export const makeBoss = (id: string, userId: string, p: SensitiveActionPayload) => post(`/admin/v1/game/families/${enc(id)}/boss`, { userId, ...p });
export const cancelBounty = (id: string, p: SensitiveActionPayload) => post(`/admin/v1/game/bounties/${enc(id)}/cancel`, p);
export const cancelHeist = (id: string, p: SensitiveActionPayload) => post(`/admin/v1/game/heists/${enc(id)}/cancel`, p);
export const adjustGoods = (id: string, goods: Partial<Record<Good, number>>, p: SensitiveActionPayload) => post(`/admin/v1/users/${enc(id)}/goods`, { goods, ...p });
export const finishBuild = (id: string, p: SensitiveActionPayload) => post(`/admin/v1/users/${enc(id)}/finish-build`, p);
export const releaseFromJail = (id: string, p: SensitiveActionPayload) => post(`/admin/v1/users/${enc(id)}/jail/release`, p);
export const resetHeat = (id: string, p: SensitiveActionPayload) => post(`/admin/v1/users/${enc(id)}/heat/reset`, p);
export const renamePlayer = (id: string, username: string, p: SensitiveActionPayload) => post(`/admin/v1/users/${enc(id)}/rename`, { username, ...p });
export const sanctionPlayer = (id: string, kind: SanctionKind, hours: number, publicNote: string, p: SensitiveActionPayload) =>
  post<{ id: string; until: string | null }>(`/admin/v1/users/${enc(id)}/sanctions`, { kind, hours, publicNote, ...p });
export const liftSanction = (id: string, p: SensitiveActionPayload) => post(`/admin/v1/sanctions/${enc(id)}/lift`, p);
export const removeMessage = (channel: Channel, id: number, p: SensitiveActionPayload) => post(`/admin/v1/moderation/messages/${channel}/${id}/remove`, p);

// ---- tours ----
export const getSeenTours = () => adminRequest<{ seen: string[] }>("/admin/v1/auth/tours").then((r) => r.seen);
export const markTourSeen = (tour: string) => post("/admin/v1/auth/tours", { tour });
export const resetTours = () => adminRequest("/admin/v1/auth/tours", { method: "DELETE" });
