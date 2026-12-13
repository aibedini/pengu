// Extended admin domain types for phases A3–A14.
// Same contract rule as types.ts: mirrors future /admin/v1/ backend payloads.

import type {
  AdminRole,
  AlertSeverity,
  DepositStatus,
  FightSummary,
  SensitiveActionPayload,
  UserStatus,
  WithdrawalStatus,
} from "./types";

// ---------------------------------------------------------------------------
// A3 — Penguin / equipment inspection & grants
// ---------------------------------------------------------------------------

export interface StatBlock {
  power: number;
  guard: number;
  speed: number;
  tactics: number;
}

export interface PenguinInspection {
  userId: string;
  level: number;
  baseStats: StatBlock;
  finalStats: StatBlock;
  /** Derived combat rating with per-source breakdown for "why is CR = N?" */
  combatRating: number;
  combatRatingBreakdown: { source: string; delta: number }[];
  equipment: EquippedItem[];
  dailyPrepBonus: { points: number; effectiveBoostPct: number; cap: number };
  gameConfigVersion: string;
}

export interface EquippedItem {
  slot: "head" | "body" | "gadget";
  itemCode: string;
  name: string;
  rarity: ItemRarity;
  modifiers: StatBlock;
  specialEffect: string | null;
}

export interface InventoryItem {
  id: string;
  itemCode: string;
  name: string;
  rarity: ItemRarity;
  slot: "head" | "body" | "gadget";
  acquiredAt: string;
  purchaseSource: "MARKETPLACE" | "GRANT" | "REWARD";
  currency: "CASH" | "VOUCHER" | null;
  pricePaid: number | null;
  equipped: boolean;
}

export type GrantType = "VOUCHER_COINS" | "COSMETIC" | "NON_CASH_ITEM";

export interface GrantRequest extends SensitiveActionPayload {
  grantType: GrantType;
  amount?: number; // for VOUCHER_COINS
  itemCode?: string; // for NON_CASH_ITEM / COSMETIC
}

// ---------------------------------------------------------------------------
// A4 — Marketplace & content
// ---------------------------------------------------------------------------

export type ItemRarity = "COMMON" | "RARE" | "EPIC" | "LEGENDARY";
export type ContentState = "DRAFT" | "REVIEW" | "SCHEDULED" | "ACTIVE" | "ARCHIVED";

export interface CatalogItem {
  code: string; // versioned, e.g. IRON_VEST_V1
  name: string;
  description: string;
  rarity: ItemRarity;
  slot: "head" | "body" | "gadget";
  modifiers: StatBlock;
  specialEffect: string | null;
  price: number;
  allowedCurrency: "CASH" | "VOUCHER";
  enabled: boolean;
  season: string;
  state: ContentState;
  purchaseCount: number;
  revenue: number;
}

export interface MarketRotation {
  id: string;
  name: string;
  state: ContentState;
  itemCodes: string[];
  startsAt: string;
  endsAt: string | null;
  createdBy: string;
  reviewedBy: string | null;
  publishedAt: string | null;
}

// ---------------------------------------------------------------------------
// A5 — Daily tasks & missions
// ---------------------------------------------------------------------------

export type MissionTrigger =
  | "LOGIN"
  | "VIEW_INTEL"
  | "VIEW_REPLAY"
  | "SET_LOADOUT"
  | "VISIT_MARKET"
  | "TRAINING"
  | "WIN_FIGHT"
  | "FIGHT_STREAK";

export interface Mission {
  code: string;
  title: string;
  description: string;
  trigger: MissionTrigger;
  target: number;
  rewardType: "XP" | "VOUCHER" | "PREP_POINTS" | "COSMETIC_PROGRESS";
  rewardAmount: number;
  startsAt: string;
  endsAt: string;
  maxCompletionsPerUser: number;
  enabled: boolean;
}

export interface MissionMetrics {
  completionRatePct: number;
  avgTasksPerUser: number;
  rewardsIssuedToday: number;
  suspiciousFarmingFlags: number;
  prepDistribution: { points: number; users: number }[];
  dailyPrepCap: number;
  maxEffectiveCombatBoostPct: number;
}

// ---------------------------------------------------------------------------
// A6 — Fight operations
// ---------------------------------------------------------------------------

export interface FightListItem {
  id: string;
  foughtAt: string;
  playerA: { id: string; username: string };
  playerB: { id: string; username: string };
  winnerId: string | null; // null = draw
  stakeCoins: number;
  gameConfigVersion: string;
  riskFlagged: boolean;
  settlementStatus: "SETTLED" | "FAILED" | "PENDING";
}

export interface ReplayEvent {
  seq: number;
  actor: "A" | "B" | "SYSTEM";
  kind: string; // ATTACK, SHIELD, EFFECT, TURN, END...
  description: string; // server-generated explanation line
  hpA: number;
  hpB: number;
}

export interface FightDetail extends FightListItem {
  ratingBeforeA: number;
  ratingBeforeB: number;
  combatRatingA: number;
  combatRatingB: number;
  levelA: number;
  levelB: number;
  loadoutA: EquippedItem[];
  loadoutB: EquippedItem[];
  dailyBonusA: number;
  dailyBonusB: number;
  replayEvents: ReplayEvent[];
  settlement: { winnerPayout: number; loserPayout: number; ledgerTxId: string } | null;
  riskIndicators: string[];
}

export interface NightControlState {
  paused: boolean;
  pauseReason: string | null;
  status: string;
  failedJobs: { id: string; step: string; error: string; retryable: boolean }[];
}

// ---------------------------------------------------------------------------
// A7 — Ledger & deposits
// ---------------------------------------------------------------------------

export interface FinanceDashboardStats {
  totalUserCashLiability: number;
  voucherSupply: number;
  confirmedDepositsToday: number;
  withdrawalsRequested: number;
  withdrawalsConfirmed: number;
  withdrawalFeesCollected: number;
  marketplaceSpend: number;
  fightLocks: number;
  fightSettlementVolume: number;
  reconciliationBalanced: boolean;
}

export interface LedgerEntry {
  id: string;
  createdAt: string;
  debitAccount: string;
  creditAccount: string;
  amount: number;
  currency: "CASH" | "VOUCHER";
  reason: string;
  referenceType: string | null;
  referenceId: string | null;
  idempotencyKey: string;
}

export interface DepositRecord {
  id: string;
  userId: string;
  username: string;
  createdAt: string;
  amount: number;
  token: string;
  network: string;
  status: DepositStatus;
  txHash: string;
  sender: string;
  recipient: string;
  confirmations: number;
  requiredConfirmations: number;
  creditedLedgerTxId: string | null;
  flags: string[]; // e.g. TX_ALREADY_USED, WRONG_TOKEN
}

// ---------------------------------------------------------------------------
// A8 — Withdrawals
// ---------------------------------------------------------------------------

export interface WithdrawalQueueItem {
  id: string;
  userId: string;
  username: string;
  requestedAt: string;
  amount: number;
  fee: number;
  netAmount: number;
  walletAddress: string;
  accountAgeDays: number;
  depositTotal: number;
  winLossNet: number;
  riskScore: number;
  status: WithdrawalStatus;
  approvals: { adminName: string; at: string }[];
  requiredApprovals: number; // two-man rule above threshold
}

export type WithdrawalRejectReason =
  | "INVALID_ADDRESS"
  | "RISK_REVIEW"
  | "ACCOUNT_RESTRICTED"
  | "DUPLICATE_REQUEST"
  | "COMPLIANCE_REVIEW";

// ---------------------------------------------------------------------------
// A9 — Risk & fraud
// ---------------------------------------------------------------------------

export interface RiskUserRow {
  userId: string;
  username: string;
  status: UserStatus;
  riskScore: number;
  reasonCodes: string[];
  action: "NONE" | "OBSERVE" | "RESTRICT_WITHDRAWAL" | "MANUAL_REVIEW" | "SUSPENDED";
  flaggedAt: string;
}

export interface RiskRelationship {
  fromUserId: string;
  toUserId: string;
  kind: "SHARED_WALLET" | "SHARED_IP" | "REFERRAL" | "REPEATED_OPPONENT";
  weight: number;
}

// ---------------------------------------------------------------------------
// A10 — Analytics
// ---------------------------------------------------------------------------

export interface AnalyticsOverview {
  dailyActiveUsers: number;
  activationRatePct: number;
  funnel: { stage: string; users: number }[]; // waitlist→invite→deposit→first fight
  dailyFightParticipationPct: number;
  marketplaceConversionPct: number;
  avgItemSpend: number;
  retentionD1Pct: number;
  retentionD7Pct: number;
  retentionD30Pct?: number;
  winLossDistribution: { wins: number; losses: number; draws: number };
  ratingBuckets: { bucket: string; players: number }[];
  taskCompletionPct: number;
  itemPerformance: {
    itemCode: string;
    pickRatePct: number;
    winRatePct: number;
    ratingAdjustedDelta: number;
    overpoweredFlag: boolean;
  }[];
}

// ---------------------------------------------------------------------------
// A11 — System health
// ---------------------------------------------------------------------------

export interface SystemHealth {
  apiUptimePct: number;
  cpuPct: number;
  ramPct: number;
  diskPct: number;
  pgConnections: number;
  pgMaxConnections: number;
  pgLatencyMs: number;
  workerStatus: "UP" | "DOWN";
  nightlyJob: { lastRunAt: string; status: "OK" | "FAILED"; durationSec: number };
  backup: { lastSuccessAt: string; sizeMb: number; lastRestoreTestAt: string; overdue: boolean };
  rpc: { name: string; role: "PRIMARY" | "FALLBACK"; up: boolean; latencyMs: number }[];
}

// ---------------------------------------------------------------------------
// A12 — Configuration & feature flags
// ---------------------------------------------------------------------------

export interface GameConfig {
  version: string;
  state: "DRAFT" | "PUBLISHED" | "SUPERSEDED";
  values: Record<string, number | string | boolean>;
  createdBy: string;
  reviewedBy: string | null;
  publishedAt: string | null;
}

export interface FeatureFlag {
  key: string; // CRYPTO_DEPOSITS_ENABLED ...
  enabled: boolean;
  description: string;
}

// ---------------------------------------------------------------------------
// A13 — Emergency operations
// ---------------------------------------------------------------------------

export interface EmergencySubsystem {
  key: "DEPOSITS" | "WITHDRAWALS" | "MARKETPLACE" | "NEW_FIGHTS" | "WAITLIST_ONLY";
  label: string;
  paused: boolean;
  pausedBy: string | null;
  pausedAt: string | null;
  pauseReason: string | null;
}

// ---------------------------------------------------------------------------
// A14 — Support tooling
// ---------------------------------------------------------------------------

export interface SupportNote {
  id: string;
  userId: string;
  adminName: string;
  note: string;
  createdAt: string;
  escalatedTo: "FINANCE" | "RISK" | null;
}

// ---------------------------------------------------------------------------
// Admin accounts & role management (admins console — Super Admin only)
// ---------------------------------------------------------------------------

export type AdminAccountStatus = "ACTIVE" | "INVITED" | "DISABLED";

export interface AdminAccount {
  adminId: string;
  displayName: string;
  handle: string; // unique short handle used as login identifier
  role: AdminRole;
  status: AdminAccountStatus;
  /** INVITED accounts have not completed first passkey enrollment yet. */
  passkeyEnrolled: boolean;
  passkeyCount: number;
  lastActiveAt: string | null;
  createdAt: string;
  activeSessions: number;
  createdBy: string;
}

export interface ProvisionAdminRequest extends SensitiveActionPayload {
  displayName: string;
  handle: string;
  role: AdminRole;
}

export interface RoleChangeRequest extends SensitiveActionPayload {
  newRole: AdminRole;
  /**
   * Dual approval: required whenever a SUPER_ADMIN is created or demoted.
   * The second approver is an independent ACTIVE admin who confirms the change.
   */
  secondApproverHandle?: string;
}

/** Tank-watch flag raised after a night (GET /admin/v1/risk/flags). Review only, never a punishment. */
export interface RiskFlag {
  id: number;
  userId: string;
  username: string;
  otherId: string | null;
  otherUsername: string | null;
  kind: "REPEAT_LOSS_TO_SAME" | "LOSS_STREAK" | "SHARED_IP_FIGHT";
  night: string;
  detail: Record<string, unknown> | null;
  clusterId: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolution: "CLEARED" | "ACTIONED" | null;
}

export interface RetentionReport {
  dau: number;
  wau: number;
  mau: number;
  retention: { day: number; cohort: number; back: number; percent: number }[];
  cohorts: { date: string; signed: number; d1Pct: number; d7Pct: number }[];
  funnel: { stage: string; users: number }[];
}

/** A timed game event (weekend boost). Fish multipliers and cosmetics only, never coins. */
export interface GameEventRow {
  id: string;
  kind: "street_fish" | "job_fish" | "heist_loot" | "bounty_hunt";
  title: string;
  multiplier: number;
  goal: number;
  startsAt: string;
  endsAt: string;
  cancelledAt: string | null;
  createdAt: string;
  players: number;
  claimed: number;
}

export interface NewGameEvent {
  kind: GameEventRow["kind"];
  title: string;
  multiplier: number;
  goal: number;
  startsAt: string;
  endsAt: string;
}
