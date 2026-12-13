// Penguin World Admin — domain types.
// Mirrors the /admin/v1/ API contract owned by the backend (Codex).
// Keep these in sync with the backend OpenAPI spec when it lands.

export type AdminRole =
  | "SUPER_ADMIN"
  | "OPERATIONS_ADMIN"
  | "FINANCE_ADMIN"
  | "RISK_ADMIN"
  | "CONTENT_ADMIN"
  | "READ_ONLY"
  | "GAME_MASTER"
  | "SUPPORT"
  | "MODERATOR";

export interface AdminSession {
  adminId: string;
  displayName: string;
  role: AdminRole;
  /** ISO timestamp of last step-up (WebAuthn) authentication. */
  authenticatedAt: string;
  /** ISO timestamp when the session expires (short-lived). */
  expiresAt: string;
}

// ---------------------------------------------------------------------------
// Users & waitlist
// ---------------------------------------------------------------------------

export type UserStatus = "WAITLISTED" | "INVITED" | "ACTIVE" | "SUSPENDED";

export interface AdminUserSummary {
  id: string;
  username: string;
  status: UserStatus;
  joinedAt: string;
  activatedAt: string | null;
  level: number;
  rating: number;
  combatRating: number;
  cashCoins: number;
  voucherCoins: number;
  walletAddress: string | null;
  referralCode: string;
  referredBy: string | null;
  lastActiveAt: string;
  riskScore: number; // 0–100
}

export interface AdminUserDetail extends AdminUserSummary {
  email: string | null; // permission-controlled at the API level
  fightHistory: FightSummary[];
  depositHistory: DepositSummary[];
  withdrawalHistory: WithdrawalSummary[];
  riskReasonCodes: string[];
}

export interface WaitlistEntry {
  id: string;
  username: string;
  position: number;
  signedUpAt: string;
  referralCode: string | null;
  invitedAt: string | null;
  inviteExpiresAt: string | null;
  status: "WAITING" | "INVITED" | "EXPIRED";
}

export interface WaitlistOverview {
  totalWaiting: number;
  oldestSignupAt: string | null;
  invitationsAvailable: number;
  activePlayerCount: number;
  maxActivePlayers: number;
  inviteExpiryHours: number;
  entries: WaitlistEntry[];
}

// ---------------------------------------------------------------------------
// Dashboard / command center
// ---------------------------------------------------------------------------

export type NightFightStatus =
  | "NOT_STARTED"
  | "LOCKING"
  | "MATCHMAKING"
  | "SIMULATING"
  | "SETTLING"
  | "COMPLETED"
  | "FAILED";

export interface NightFightWidget {
  status: NightFightStatus;
  eligiblePlayers: number;
  expectedMatches: number;
  unmatchedPlayers: number;
  lockedLoadouts: number;
  lockedStakes: number;
  matchmakingAt: string | null;
  simulationStatus: "PENDING" | "RUNNING" | "DONE" | "FAILED";
  settlementStatus: "PENDING" | "RUNNING" | "DONE" | "FAILED";
}

export type AlertSeverity = "CRITICAL" | "WARNING" | "INFO";

export interface OpsAlert {
  id: string;
  severity: AlertSeverity;
  message: string;
  createdAt: string;
  acknowledged: boolean;
}

export interface DashboardStats {
  activePlayers: number;
  waitlistedPlayers: number;
  invitedPlayers: number;
  eligibleForTonight: number;
  tonightMatchCount: number;
  playersMissingFightBalance: number;
  totalCashCoins: number;
  totalVoucherCoins: number;
  pendingDeposits: number;
  pendingWithdrawals: number;
  riskAlerts: number;
  fightFailures: number;
  systemStatus: "OPERATIONAL" | "DEGRADED" | "OUTAGE";
  nightFight: NightFightWidget;
  alerts: OpsAlert[];
}

// ---------------------------------------------------------------------------
// Fights (summaries only for A2 user detail; full module is A6)
// ---------------------------------------------------------------------------

export interface FightSummary {
  id: string;
  foughtAt: string;
  opponentId: string;
  opponentUsername: string;
  result: "WIN" | "LOSS" | "DRAW";
  stakeCoins: number;
  ratingDelta: number;
  gameConfigVersion: string;
}

// ---------------------------------------------------------------------------
// Finance (summaries only for A2 user detail; full modules are A7/A8)
// ---------------------------------------------------------------------------

export type DepositStatus =
  | "DETECTED"
  | "VERIFYING"
  | "CONFIRMED"
  | "CREDITED"
  | "REJECTED";

export interface DepositSummary {
  id: string;
  createdAt: string;
  amount: number;
  token: string;
  network: string;
  status: DepositStatus;
  txHash: string;
}

export type WithdrawalStatus =
  | "REQUESTED"
  | "PENDING_REVIEW"
  | "APPROVED"
  | "BROADCAST"
  | "CONFIRMED"
  | "REJECTED"
  | "CANCELLED";

export interface WithdrawalSummary {
  id: string;
  requestedAt: string;
  amount: number;
  fee: number;
  netAmount: number;
  status: WithdrawalStatus;
  walletAddress: string;
}

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------

export interface AuditEvent {
  id: string;
  adminId: string;
  adminName: string;
  action: string; // e.g. ADMIN_SUSPEND_USER
  targetType: string;
  targetId: string;
  reason: string;
  reference: string | null;
  requestId: string;
  createdAt: string;
  metadata?: Record<string, unknown> | null;
}

/** Payload every sensitive action request must carry. */
export interface SensitiveActionPayload {
  reason: string;
  reference?: string;
}
