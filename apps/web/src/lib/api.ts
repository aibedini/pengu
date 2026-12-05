import type {
  ActivationResult,
  AdmissionCapacity,
  AdmissionPosition,
  BattleTodayResponse,
  ChatMessage,
  Conversation,
  GameNotification,
  DistrictWorks,
  Hideout,
  TradeBook,
  TradeOffer,
  HideoutCatalog,
  ProgressResponse,
  Streak,
  TurfResponse,
  UnreadCounts,
  Deposit,
  FightDetail,
  HomeResponse,
  LeaderboardEntry,
  LeaderboardResponse,
  LoadoutBody,
  MarketCatalog,
  MeResponse,
  PenguinResponse,
  PurchaseResult,
  WalletResponse,
  Withdrawal,
} from "./types";

/**
 * Typed fetch client for the PENGU API (packages/contracts/openapi.yaml).
 * Auth is cookie-based (`pengu_session`, HttpOnly) — nothing stored client-side.
 */

// Same-origin by default: Next rewrites /api/* to the Go API in dev,
// Caddy routes it in production. NEXT_PUBLIC_API_URL is only an override
// for special setups (e.g. pointing the web build at a remote API).
const BASE_URL = `${process.env.NEXT_PUBLIC_API_URL ?? ""}/api/v1`;

export class ApiError extends Error {
  code: string;
  status: number;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...init?.headers },
    ...init,
  });

  if (!res.ok) {
    let code = "UNKNOWN";
    let message = `Request failed with status ${res.status}`;
    try {
      const body = (await res.json()) as { code?: string; message?: string };
      if (body.code) code = body.code;
      if (body.message) message = body.message;
    } catch {
      // non-JSON error body — keep defaults
    }
    throw new ApiError(res.status, code, message);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export function idempotencyKey() {
  return crypto.randomUUID();
}

export function getPenguin(): Promise<PenguinResponse> {
  return request<PenguinResponse>("/penguin");
}

export function putLoadout(
  body: LoadoutBody,
  key: string = idempotencyKey()
): Promise<PenguinResponse> {
  return request<PenguinResponse>("/penguin/loadout", {
    method: "PUT",
    headers: { "Idempotency-Key": key },
    body: JSON.stringify(body),
  });
}

export function signup(
  username: string,
  password: string,
  referralCode?: string
): Promise<unknown> {
  return request("/auth/signup", {
    method: "POST",
    body: JSON.stringify({
      username,
      password,
      ...(referralCode ? { referralCode } : {}),
    }),
  });
}

export function login(username: string, password: string): Promise<unknown> {
  return request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
}

export function getMe(): Promise<MeResponse> {
  return request<MeResponse>("/auth/me");
}

export function getAdmissionStatus(): Promise<AdmissionCapacity> {
  return request<AdmissionCapacity>("/admission/status");
}

export function getPosition(): Promise<AdmissionPosition> {
  return request<AdmissionPosition>("/admission/position");
}

export function activate(
  depositTxHash: string,
  key: string = idempotencyKey()
): Promise<ActivationResult> {
  return request<ActivationResult>("/activation", {
    method: "POST",
    headers: { "Idempotency-Key": key },
    body: JSON.stringify({ depositTxHash }),
  });
}

export function getHome(): Promise<HomeResponse> {
  return request<HomeResponse>("/home");
}

export function getCatalog(): Promise<MarketCatalog> {
  return request<MarketCatalog>("/market/catalog");
}

export function purchase(
  itemId: string,
  currency: "CASH_COINS" | "VOUCHER_COINS",
  key: string = idempotencyKey()
): Promise<PurchaseResult> {
  return request<PurchaseResult>("/market/purchase", {
    method: "POST",
    headers: { "Idempotency-Key": key },
    body: JSON.stringify({ itemId, currency }),
  });
}

export function getWallet(): Promise<WalletResponse> {
  return request<WalletResponse>("/wallet");
}

export function submitDeposit(
  txHash: string,
  key: string = idempotencyKey()
): Promise<Deposit> {
  return request<Deposit>("/deposits", {
    method: "POST",
    headers: { "Idempotency-Key": key },
    body: JSON.stringify({ txHash }),
  });
}

export function requestWithdrawal(
  amountCoins: number,
  key: string = idempotencyKey()
): Promise<Withdrawal> {
  return request<Withdrawal>("/withdrawals", {
    method: "POST",
    headers: { "Idempotency-Key": key },
    body: JSON.stringify({ amountCoins }),
  });
}

export function getBattleToday(): Promise<BattleTodayResponse> {
  return request<BattleTodayResponse>("/battle/today");
}

export function getFight(fightId: string): Promise<FightDetail> {
  return request<FightDetail>(`/battle/fights/${encodeURIComponent(fightId)}`);
}

// --- Leaderboard ---

export function getLeaderboard(
  period: "global" | "weekly" | "streak" = "global",
  limit = 50
): Promise<LeaderboardResponse> {
  return request<LeaderboardResponse>(
    `/leaderboard?period=${period}&limit=${limit}`
  );
}

export function getLeaderboardMe(
  period: "global" | "weekly" | "streak" = "global"
): Promise<LeaderboardEntry> {
  return request<LeaderboardEntry>(`/leaderboard/me?period=${period}`);
}

// --- Hideout & turf ---

export function getHideout(): Promise<Hideout> {
  return request<Hideout>("/hideout");
}

export function getHideoutCatalog(): Promise<HideoutCatalog> {
  return request<HideoutCatalog>("/hideout/catalog");
}

export function upgradeBuilding(slot: number, building?: string): Promise<Hideout> {
  return request<Hideout>(`/hideout/buildings/${slot}/upgrade`, {
    method: "POST",
    body: JSON.stringify(building ? { building } : {}),
  });
}

export function research(tech: string): Promise<Hideout> {
  return request<Hideout>(`/hideout/research/${encodeURIComponent(tech)}`, { method: "POST" });
}

export function getDistrictWorks(): Promise<DistrictWorks> {
  return request<DistrictWorks>("/district/works");
}

export function donateToWorks(fish: number): Promise<{ works: DistrictWorks; leveledUp: boolean }> {
  return request<{ works: DistrictWorks; leveledUp: boolean }>("/district/works/donate", {
    method: "POST",
    body: JSON.stringify({ fish }),
  });
}

export function getTradeBook(good: string): Promise<TradeBook> {
  return request<TradeBook>(`/trade?good=${encodeURIComponent(good)}`);
}

export function createOffer(good: string, quantity: number, priceFish: number): Promise<TradeOffer> {
  return request<TradeOffer>("/trade/offers", {
    method: "POST",
    body: JSON.stringify({ good, quantity, priceFish }),
  });
}

export function buyOffer(id: string, quantity: number): Promise<TradeOffer> {
  return request<TradeOffer>(`/trade/offers/${id}/buy`, { method: "POST", body: JSON.stringify({ quantity }) });
}

export function cancelOffer(id: string): Promise<TradeOffer> {
  return request<TradeOffer>(`/trade/offers/${id}/cancel`, { method: "POST" });
}

export function moveDistrict(districtId: number): Promise<Hideout> {
  return request<Hideout>("/hideout/district", {
    method: "POST",
    body: JSON.stringify({ districtId }),
  });
}

export function getTurf(): Promise<TurfResponse> {
  return request<TurfResponse>("/turf");
}

// --- Social ---

export function getConversations(): Promise<{ conversations: Conversation[] }> {
  return request("/messages");
}

export function getThread(username: string, before?: number): Promise<{ messages: ChatMessage[] }> {
  const q = before ? `?before=${before}` : "";
  return request(`/messages/${encodeURIComponent(username)}${q}`);
}

export function sendMessage(username: string, body: string): Promise<ChatMessage> {
  return request<ChatMessage>(`/messages/${encodeURIComponent(username)}`, {
    method: "POST",
    body: JSON.stringify({ body }),
  });
}

export function getDistrictChat(after = 0): Promise<{ districtId: number; messages: ChatMessage[] }> {
  return request(`/district-chat${after ? `?after=${after}` : ""}`);
}

export function postDistrictChat(body: string): Promise<ChatMessage> {
  return request<ChatMessage>("/district-chat", {
    method: "POST",
    body: JSON.stringify({ body }),
  });
}

export function setBlocked(username: string, blocked: boolean): Promise<void> {
  return request<void>(`/blocks/${encodeURIComponent(username)}`, {
    method: blocked ? "PUT" : "DELETE",
  });
}

export function getNotifications(): Promise<{ notifications: GameNotification[] }> {
  return request("/notifications");
}

export function markNotificationsRead(): Promise<void> {
  return request<void>("/notifications/read", { method: "POST" });
}

export function getUnread(): Promise<UnreadCounts> {
  return request<UnreadCounts>("/unread");
}

// --- Progress ---

export function getProgress(): Promise<ProgressResponse> {
  return request<ProgressResponse>("/progress");
}

export function claimStreak(): Promise<{ streak: Streak; rewardFish: number; rewardXp: number }> {
  return request("/streak/claim", { method: "POST" });
}

// --- Dev ---

export function devRunFight(): Promise<{
  night: string;
  seeded: { username: string; userId: string; status: string; power: number; guard: number; speed: number; tactics: number }[];
  locked: number;
  skipped: number;
  paired: number;
  fights: { fightId: string; playerA: string; playerB: string; resultA: string; resultB: string }[];
  unmatched: number;
}> {
  return request("/dev/run-fight", { method: "POST" });
}
