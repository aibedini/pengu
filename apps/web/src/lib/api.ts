import type {
  Currency,
  FriendsResponse,
  PlayerResponse,
  FamilyChatMessage,
  FamilySummary,
  MyFamily,
  FightCard,
  TodoItem,
  TutorialFight,
  TutorialState,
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
  TurfLive,
  MissionBoard,
  MissionState,
  SeasonReward,
  FightVerification,
  Rivalry,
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
  CrewJob,
  Expansion,
  FavorKey,
  Godfather,
  Mentor,
  RaidBoard,
  RaidResult,
  ScoutResult,
  FightBuild,
  FightBuildState,
  OpponentResponse,
  FightAnalysis,
  SeasonResponse,
  StreetBoard,
  StreetFightResult,
  BountiesResponse,
  EventsResponse,
  PassResponse,
  SpeedupQuote,
  VipResponse,
  HeistResponse,
  HeistRole,
  JobsResponse,
  JobResult,
  CosmeticsResponse,
  InviteResponse,
  PlayerStyle,
  ShareKind,
  HuntResult,
  SandboxResult,
} from "./types";
import { errorText } from "./fa";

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

  /** `message` is always Persian, picked by error code (see lib/fa.ts). */
  /** The English server text, for logs only. Never show it to players. */
  serverMessage?: string;

  constructor(status: number, code: string, serverMessage?: string) {
    super(errorText(code));
    this.serverMessage = serverMessage;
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

export function getFightBuild(): Promise<FightBuildState> {
  return request<FightBuildState>("/battle/build");
}

export function putFightBuild(build: FightBuild, key: string = idempotencyKey()): Promise<FightBuildState> {
  return request<FightBuildState>("/battle/build", {
    method: "PUT",
    headers: { "Idempotency-Key": key },
    body: JSON.stringify(build),
  });
}

export function getOpponent(): Promise<OpponentResponse> {
  return request<OpponentResponse>("/battle/opponent");
}

export function getFightAnalysis(fightId: string): Promise<FightAnalysis> {
  return request<FightAnalysis>(`/battle/fights/${fightId}/analysis`);
}

export function getSeason(): Promise<SeasonResponse> {
  return request<SeasonResponse>("/season");
}

export function getTurfLive(): Promise<TurfLive> {
  return request<TurfLive>("/turf/live");
}

export function getRivalries(): Promise<{ rivalries: Rivalry[] }> {
  return request<{ rivalries: Rivalry[] }>("/rivalries");
}

export function askRevenge(fightId: string): Promise<Rivalry> {
  return request<Rivalry>("/rivalries", { method: "POST", body: JSON.stringify({ fightId }) });
}

export function answerRevenge(id: string, accept: boolean): Promise<Rivalry> {
  return request<Rivalry>(`/rivalries/${encodeURIComponent(id)}/${accept ? "accept" : "decline"}`, { method: "POST" });
}

export function claimSeasonReward(season: number): Promise<SeasonReward> {
  return request<SeasonReward>(`/season/rewards/${season}/claim`, { method: "POST" });
}

// --- Friends and rivals ---

export function getFriends(): Promise<FriendsResponse> {
  return request<FriendsResponse>("/friends");
}

export function follow(username: string): Promise<void> {
  return request<void>(`/friends/${encodeURIComponent(username)}`, { method: "PUT" });
}

export function unfollow(username: string): Promise<void> {
  return request<void>(`/friends/${encodeURIComponent(username)}`, { method: "DELETE" });
}

export function getPlayer(username: string): Promise<PlayerResponse> {
  return request<PlayerResponse>(`/players/${encodeURIComponent(username)}`);
}

// --- Timed events ---

export function getEvents(): Promise<EventsResponse> {
  return request<EventsResponse>("/events");
}

export function getEventTop(id: string): Promise<{ top: { username: string; points: number }[] }> {
  return request(`/events/${encodeURIComponent(id)}/top`);
}

export function claimEvent(id: string): Promise<{ fish: number; cosmetics: string[]; rank: number }> {
  return request(`/events/${encodeURIComponent(id)}/claim`, { method: "POST" });
}

// --- Family heists ---

export function getHeist(): Promise<HeistResponse> {
  return request<HeistResponse>("/family/heist");
}

export function planHeist(kind: string): Promise<{ id: string }> {
  return request("/family/heist", { method: "POST", body: JSON.stringify({ kind }) });
}

export function joinHeist(role: HeistRole): Promise<void> {
  return request("/family/heist/join", { method: "POST", body: JSON.stringify({ role }) });
}

export function leaveHeist(): Promise<void> {
  return request("/family/heist/leave", { method: "POST" });
}

export function startHeist(): Promise<{ chance: number; endsAt: string }> {
  return request("/family/heist/start", { method: "POST" });
}

export function cancelHeist(): Promise<void> {
  return request("/family/heist/cancel", { method: "POST" });
}

// --- Crime jobs, jail and bail ---

export function getJobs(): Promise<JobsResponse> {
  return request<JobsResponse>("/jobs");
}

export function doJob(key: string): Promise<JobResult> {
  return request<JobResult>(`/jobs/${encodeURIComponent(key)}`, { method: "POST" });
}

export function payBail(username: string): Promise<{ fish: number }> {
  return request(`/jail/${encodeURIComponent(username)}/bail`, { method: "POST" });
}

// --- Share cards, invite ladder, cosmetics ---

export function createShare(kind: ShareKind, id = ""): Promise<{ code: string; path: string }> {
  return request("/share", { method: "POST", body: JSON.stringify({ kind, id }) });
}

export function getInvite(): Promise<InviteResponse> {
  return request<InviteResponse>("/invite");
}

export function claimInvite(): Promise<{ fish: number; cosmetics: string[] }> {
  return request("/invite/claim", { method: "POST" });
}

export function getCosmetics(): Promise<CosmeticsResponse> {
  return request<CosmeticsResponse>("/cosmetics");
}

export function putStyle(frame: string, nameColor: string): Promise<PlayerStyle> {
  return request<PlayerStyle>("/cosmetics/style", { method: "PUT", body: JSON.stringify({ frame, nameColor }) });
}

// --- Bounties («جایزه روی سر») ---

export function getBounties(): Promise<BountiesResponse> {
  return request<BountiesResponse>("/bounties");
}

export function placeBounty(target: string, fish: number): Promise<{ id: string; fish: number; totalOnTarget: number }> {
  return request("/bounties", { method: "POST", body: JSON.stringify({ target, fish }) });
}

export function huntBounty(username: string, key: string = idempotencyKey()): Promise<HuntResult> {
  return request<HuntResult>(`/bounties/${encodeURIComponent(username)}/hunt`, { method: "POST", headers: { "Idempotency-Key": key } });
}

// --- Families («باند») ---

export function getMyFamily(): Promise<MyFamily> {
  return request<MyFamily>("/family");
}

export function listFamilies(q = ""): Promise<{ families: FamilySummary[] }> {
  return request<{ families: FamilySummary[] }>(`/families${q ? `?q=${encodeURIComponent(q)}` : ""}`);
}

export function topFamilies(): Promise<{ families: FamilySummary[] }> {
  return request<{ families: FamilySummary[] }>("/families/top");
}

export function createFamily(body: { name: string; tag: string; motto: string; open: boolean }): Promise<MyFamily> {
  return request<MyFamily>("/families", { method: "POST", body: JSON.stringify(body) });
}

export function joinFamily(id: string): Promise<{ joined: boolean; requested: boolean }> {
  return request<{ joined: boolean; requested: boolean }>(`/families/${encodeURIComponent(id)}/join`, { method: "POST" });
}

export function cancelFamilyRequest(id: string): Promise<void> {
  return request<void>(`/families/${encodeURIComponent(id)}/join`, { method: "DELETE" });
}

export function leaveFamily(): Promise<MyFamily> {
  return request<MyFamily>("/family/leave", { method: "POST" });
}

export function familySettings(open: boolean, motto: string): Promise<MyFamily> {
  return request<MyFamily>("/family/settings", { method: "PUT", body: JSON.stringify({ open, motto }) });
}

export function answerFamilyRequest(username: string, accept: boolean): Promise<MyFamily> {
  return request<MyFamily>(`/family/requests/${encodeURIComponent(username)}/${accept ? "accept" : "decline"}`, { method: "POST" });
}

export function setFamilyRole(username: string, role: string): Promise<MyFamily> {
  return request<MyFamily>(`/family/members/${encodeURIComponent(username)}/role`, { method: "POST", body: JSON.stringify({ role }) });
}

export function kickFromFamily(username: string): Promise<MyFamily> {
  return request<MyFamily>(`/family/members/${encodeURIComponent(username)}/kick`, { method: "POST" });
}

export function getFamilyChat(after = 0): Promise<{ messages: FamilyChatMessage[]; looks?: Record<string, import("./types").ChatLook> }> {
  return request<{ messages: FamilyChatMessage[] }>(`/family/chat?after=${after}`);
}

export function postFamilyChat(body: string): Promise<FamilyChatMessage> {
  return request<FamilyChatMessage>("/family/chat", { method: "POST", body: JSON.stringify({ body }) });
}

export function askFamilyHelp(): Promise<MyFamily> {
  return request<MyFamily>("/family/help", { method: "POST" });
}

export function giveFamilyHelp(id: string): Promise<{ cutSeconds: number; rewardFish: number; helpsToday: number }> {
  return request<{ cutSeconds: number; rewardFish: number; helpsToday: number }>(`/family/help/${encodeURIComponent(id)}`, { method: "POST" });
}

export function getTutorial(): Promise<TutorialState> {
  return request<TutorialState>("/tutorial");
}

export function tutorialFight(plan: FightCard[]): Promise<TutorialFight> {
  return request<TutorialFight>("/tutorial/fight", { method: "POST", body: JSON.stringify({ plan }) });
}

export function getTodo(): Promise<{ items: TodoItem[] }> {
  return request<{ items: TodoItem[] }>("/todo");
}

export function getMissions(): Promise<MissionBoard> {
  return request<MissionBoard>("/missions");
}

export function claimMission(key: string): Promise<MissionState> {
  return request<MissionState>(`/missions/${encodeURIComponent(key)}/claim`, { method: "POST" });
}

export function getStreet(): Promise<StreetBoard> {
  return request<StreetBoard>("/street");
}

export function streetFight(key: string = idempotencyKey()): Promise<StreetFightResult> {
  return request<StreetFightResult>("/street/fight", { method: "POST", headers: { "Idempotency-Key": key } });
}

export function runSandbox(build: FightBuild, dummy: string): Promise<SandboxResult> {
  return request<SandboxResult>("/battle/sandbox", { method: "POST", body: JSON.stringify({ build, dummy }) });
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

export function logout(): Promise<void> {
  return request<void>("/auth/logout", { method: "POST" });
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

export function getFightVerification(fightId: string): Promise<FightVerification> {
  return request<FightVerification>(`/battle/fights/${encodeURIComponent(fightId)}/verify`);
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

export function hireCrew(count: number): Promise<Hideout> {
  return request<Hideout>("/hideout/crew/hire", { method: "POST", body: JSON.stringify({ count }) });
}

export function dismissCrew(count: number): Promise<Hideout> {
  return request<Hideout>("/hideout/crew/dismiss", { method: "POST", body: JSON.stringify({ count }) });
}

export function assignCrew(jobs: Record<CrewJob, number>): Promise<Hideout> {
  return request<Hideout>("/hideout/crew", { method: "PUT", body: JSON.stringify({ jobs }) });
}

export function getRaidBoard(): Promise<RaidBoard> {
  return request<RaidBoard>("/raids");
}

export function scoutHideout(hideoutId: string, mission: import("./types").SpyMissionKey = "scout"): Promise<ScoutResult> {
  return request<ScoutResult>(`/raids/${hideoutId}/scout`, { method: "POST", body: JSON.stringify({ mission }) });
}

export function raidHideout(hideoutId: string): Promise<RaidResult> {
  return request<RaidResult>(`/raids/${hideoutId}/attack`, { method: "POST" });
}

export function getHideouts(): Promise<Expansion> {
  return request<Expansion>("/hideouts");
}

export function foundHideout(districtId: number, name: string): Promise<Hideout> {
  return request<Hideout>("/hideouts", { method: "POST", body: JSON.stringify({ districtId, name }) });
}

export function selectHideout(id: string): Promise<Hideout> {
  return request<Hideout>(`/hideouts/${id}/select`, { method: "POST" });
}

export function transferGoods(to: string, goods: Record<string, number>): Promise<Hideout> {
  return request<Hideout>("/hideouts/transfer", { method: "POST", body: JSON.stringify({ to, goods }) });
}

export function getGodfather(): Promise<Godfather> {
  return request<Godfather>("/godfather");
}

export function claimFavor(favor: FavorKey): Promise<Godfather> {
  return request<Godfather>("/godfather/claim", { method: "POST", body: JSON.stringify({ favor }) });
}

export function getMentor(): Promise<Mentor> {
  return request<Mentor>("/mentor");
}

export function claimMentor(): Promise<{ mentor: Mentor; rewardFish: number; rewardXp: number }> {
  return request<{ mentor: Mentor; rewardFish: number; rewardXp: number }>("/mentor/claim", { method: "POST" });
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

export function getDistrictChat(after = 0): Promise<{ districtId: number; messages: ChatMessage[]; looks?: Record<string, import("./types").ChatLook> }> {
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

// --- Season pass, speed-ups and VIP ---

export function getPass(): Promise<PassResponse> {
  return request<PassResponse>("/pass");
}

export function claimPass(): Promise<{ goods: Record<string, number>; cosmetics: string[]; tier: number }> {
  return request("/pass/claim", { method: "POST" });
}

export function buyPassPremium(currency: Currency, key: string = idempotencyKey()): Promise<{ season: number; premium: boolean }> {
  return request("/pass/premium", { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify({ currency }) });
}

export function getSpeedupQuote(): Promise<SpeedupQuote> {
  return request<SpeedupQuote>("/hideout/speedup");
}

export function buySpeedup(currency: Currency, maxPrice: number, key: string = idempotencyKey()): Promise<{ price: number; finishesAt: string }> {
  return request("/hideout/speedup", { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify({ currency, maxPrice }) });
}

export function getVip(): Promise<VipResponse> {
  return request<VipResponse>("/vip");
}

export function buyVip(currency: Currency, key: string = idempotencyKey()): Promise<{ active: boolean; until: string }> {
  return request("/vip", { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify({ currency }) });
}

// --- Outside notifications: bot chats and browser push ---

export function getNotify(): Promise<import("./types").NotifySettings> {
  return request("/notify");
}

export function putNotify(muted: boolean, quiet: boolean): Promise<import("./types").NotifySettings> {
  return request("/notify", { method: "PUT", body: JSON.stringify({ muted, quiet }) });
}

export function linkNotify(channel: import("./types").NotifyChannel): Promise<{ code: string; url: string }> {
  return request(`/notify/link/${channel}`, { method: "POST" });
}

export function unlinkNotify(channel: import("./types").NotifyChannel): Promise<void> {
  return request(`/notify/link/${channel}`, { method: "DELETE" });
}

export function savePushSubscription(sub: PushSubscriptionJSON): Promise<void> {
  return request("/notify/push", { method: "POST", body: JSON.stringify(sub) });
}

export function deletePushSubscription(endpoint: string): Promise<void> {
  return request("/notify/push", { method: "DELETE", body: JSON.stringify({ endpoint }) });
}

// --- Street gangs and the district boss ---

export function getGangs(): Promise<import("./types").GangsResponse> {
  return request("/gangs");
}

export function attackGang(): Promise<{ result: import("./types").NPCResult; level: number; xp: number }> {
  return request("/gangs/attack", { method: "POST" });
}

export function getBoss(): Promise<import("./types").BossResponse> {
  return request("/boss");
}

export function hitBoss(): Promise<{ damage: number; hp: number; killed: boolean; fish: number }> {
  return request("/boss/hit", { method: "POST" });
}

export function getRankings(board: import("./types").RankBoardKey): Promise<import("./types").RankingsResponse> {
  return request(`/rankings?board=${board}`);
}

export function getChest(): Promise<import("./types").ChestState> {
  return request("/chest");
}

export function openChest(): Promise<{ reward: import("./types").ChestReward; nextAt: string }> {
  return request("/chest/open", { method: "POST" });
}

export function proposePact(familyId: string): Promise<MyFamily> {
  return request<MyFamily>(`/families/${familyId}/pact`, { method: "POST" });
}

export function acceptPact(pactId: string): Promise<MyFamily> {
  return request<MyFamily>(`/family/pacts/${pactId}/accept`, { method: "POST" });
}

export function endPact(pactId: string): Promise<MyFamily> {
  return request<MyFamily>(`/family/pacts/${pactId}`, { method: "DELETE" });
}

export function getFamilyBlocks(): Promise<import("./types").FamilyBlocks> {
  return request("/family/blocks");
}

export function claimFamilyBlocks(): Promise<{ fish: number }> {
  return request("/family/blocks/claim", { method: "POST" });
}

export function getVacation(): Promise<import("./types").VacationState> {
  return request("/vacation");
}

export function startVacation(days: number): Promise<import("./types").VacationState> {
  return request("/vacation", { method: "POST", body: JSON.stringify({ days }) });
}

export function endVacation(): Promise<import("./types").VacationState> {
  return request("/vacation/end", { method: "POST" });
}

export function getExpeditions(): Promise<import("./types").ExpeditionsResponse> {
  return request("/expeditions");
}

export function startExpedition(dest: string): Promise<import("./types").ExpeditionsResponse> {
  return request("/expeditions", { method: "POST", body: JSON.stringify({ dest }) });
}

export function claimExpedition(): Promise<{ reward: import("./types").ExpeditionReward }> {
  return request("/expeditions/claim", { method: "POST" });
}

export function getHallOfFame(): Promise<import("./types").HallOfFame> {
  return request("/hall-of-fame");
}
