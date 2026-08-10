import type {
  AdminUserDetail,
  AdminUserSummary,
  AuditEvent,
  DashboardStats,
  DepositSummary,
  FightSummary,
  OpsAlert,
  UserStatus,
  WaitlistEntry,
  WithdrawalSummary,
} from "../types";

// Deterministic PRNG so mock data is stable across renders/restarts.
function mulberry32(seed: number) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(20260810);
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));

const NOW = Date.now();
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const daysAgo = (d: number) => hoursAgo(d * 24);

const FIRST = [
  "frosty", "waddle", "blizzard", "tux", "glacier", "pebble", "iceberg", "snow",
  "chilly", "arctic", "flurry", "puffin", "sleet", "polar", "nippy", "frost",
  "brine", "krill", "shiver", "drift",
];
const LAST = [
  "king", "hopper", "slider", "diver", "scout", "chief", "rook", "byte",
  "fang", "wing", "storm", "shade", "spark", "brook", "ash", "reef",
];

const STATUSES: readonly UserStatus[] = ["ACTIVE", "ACTIVE", "ACTIVE", "ACTIVE", "SUSPENDED"];

function makeUser(i: number): AdminUserSummary {
  const username = `${pick(FIRST)}_${pick(LAST)}_${i}`;
  const status = pick(STATUSES);
  const joined = daysAgo(int(2, 90));
  return {
    id: `usr_${(10000 + i).toString()}`,
    username,
    status,
    joinedAt: joined,
    activatedAt: status === "ACTIVE" || status === "SUSPENDED" ? daysAgo(int(1, 60)) : null,
    level: int(1, 30),
    rating: int(800, 2400),
    combatRating: int(120, 520),
    cashCoins: int(0, 5000) / 100 * 100,
    voucherCoins: int(0, 900),
    walletAddress: rand() > 0.3 ? `0x${(1000 + i).toString(16)}${"ab19c4d2".repeat(4)}${i}` : null,
    referralCode: `PGU-${(1000 + i).toString(36).toUpperCase()}`,
    referredBy: rand() > 0.7 ? `usr_${10000 + int(0, Math.max(0, i - 1))}` : null,
    lastActiveAt: hoursAgo(int(0, 72)),
    riskScore: int(0, 100),
  };
}

export const MOCK_USERS: AdminUserSummary[] = Array.from({ length: 48 }, (_, i) => makeUser(i + 1));

function makeFights(user: AdminUserSummary): FightSummary[] {
  const n = int(3, 12);
  return Array.from({ length: n }, (_, i) => {
    const opponent = pick(MOCK_USERS.filter((u) => u.id !== user.id));
    const result = pick(["WIN", "LOSS", "WIN", "LOSS", "DRAW"] as const);
    return {
      id: `fght_${user.id.slice(4)}_${i}`,
      foughtAt: daysAgo(int(0, 30)),
      opponentId: opponent.id,
      opponentUsername: opponent.username,
      result,
      stakeCoins: 10,
      ratingDelta: result === "WIN" ? int(8, 25) : result === "LOSS" ? -int(8, 25) : int(-3, 3),
      gameConfigVersion: `v1.${int(0, 3)}`,
    };
  }).sort((a, b) => b.foughtAt.localeCompare(a.foughtAt));
}

function makeDeposits(user: AdminUserSummary): DepositSummary[] {
  if (!user.walletAddress || rand() > 0.6) return [];
  const n = int(1, 4);
  return Array.from({ length: n }, (_, i) => ({
    id: `dep_${user.id.slice(4)}_${i}`,
    createdAt: daysAgo(int(0, 45)),
    amount: pick([10, 25, 50, 100, 250]),
    token: "USDT",
    network: "BSC",
    status: pick(["CREDITED", "CREDITED", "CREDITED", "CONFIRMED", "REJECTED"] as const),
    txHash: `0x${(i * 7919 + 13).toString(16)}${"deadbeef".repeat(7)}`,
  })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function makeWithdrawals(user: AdminUserSummary): WithdrawalSummary[] {
  if (user.cashCoins < 100 || rand() > 0.5) return [];
  const n = int(1, 3);
  return Array.from({ length: n }, (_, i) => {
    const amount = pick([20, 40, 60, 100]);
    return {
      id: `wd_${user.id.slice(4)}_${i}`,
      requestedAt: daysAgo(int(0, 20)),
      amount,
      fee: 1,
      netAmount: amount - 1,
      status: pick(["CONFIRMED", "CONFIRMED", "PENDING_REVIEW", "REJECTED"] as const),
      walletAddress: user.walletAddress ?? "0xunknown",
    };
  }).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
}

const RISK_CODES = [
  "MULTI_ACCOUNT_SUSPECT",
  "DEPOSIT_WITHDRAW_PATTERN",
  "REPEATED_OPPONENT",
  "REFERRAL_RING_MEMBER",
  "SHARED_IP_CLUSTER",
  "FAILED_WITHDRAWAL_BURST",
];

export function getUserDetail(id: string): AdminUserDetail | null {
  const user = MOCK_USERS.find((u) => u.id === id);
  if (!user) return null;
  const codes = user.riskScore > 60 ? [pick(RISK_CODES), pick(RISK_CODES)] : user.riskScore > 30 ? [pick(RISK_CODES)] : [];
  return {
    ...user,
    email: rand() > 0.4 ? `${user.username}@example.com` : null,
    fightHistory: makeFights(user),
    depositHistory: makeDeposits(user),
    withdrawalHistory: makeWithdrawals(user),
    riskReasonCodes: [...new Set(codes)],
  };
}

// ---------------------------------------------------------------------------
// Waitlist
// ---------------------------------------------------------------------------

export const MOCK_WAITLIST: WaitlistEntry[] = Array.from({ length: 37 }, (_, i) => {
  const invited = i < 6;
  return {
    id: `wl_${20000 + i}`,
    username: `${pick(FIRST)}_${pick(LAST)}_${100 + i}`,
    position: i + 1,
    signedUpAt: daysAgo(40 - i),
    referralCode: rand() > 0.6 ? `PGU-${(2000 + i).toString(36).toUpperCase()}` : null,
    invitedAt: invited ? hoursAgo(int(2, 30)) : null,
    inviteExpiresAt: invited ? hoursAgo(-int(10, 46)) : null,
    status: invited ? "INVITED" : "WAITING",
  };
});

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export const MOCK_ALERTS: OpsAlert[] = [
  {
    id: "al_1",
    severity: "CRITICAL",
    message: "Ledger imbalance detected: assets/liabilities off by 12.50 coins (reconciliation job)",
    createdAt: hoursAgo(1),
    acknowledged: false,
  },
  {
    id: "al_2",
    severity: "WARNING",
    message: "Withdrawal queue unusually large: 23 pending (threshold 15)",
    createdAt: hoursAgo(3),
    acknowledged: false,
  },
  {
    id: "al_3",
    severity: "WARNING",
    message: "Primary BSC RPC provider latency degraded (p95 2.4s)",
    createdAt: hoursAgo(5),
    acknowledged: true,
  },
  {
    id: "al_4",
    severity: "INFO",
    message: "Marketplace rotation 2026-W33 published by content admin",
    createdAt: hoursAgo(9),
    acknowledged: true,
  },
];

export const MOCK_DASHBOARD: DashboardStats = {
  activePlayers: 812,
  waitlistedPlayers: MOCK_WAITLIST.filter((w) => w.status === "WAITING").length,
  invitedPlayers: MOCK_WAITLIST.filter((w) => w.status === "INVITED").length,
  eligibleForTonight: 764,
  tonightMatchCount: 382,
  playersMissingFightBalance: 17,
  totalCashCoins: 142_530,
  totalVoucherCoins: 388_910,
  pendingDeposits: 6,
  pendingWithdrawals: 23,
  riskAlerts: 9,
  fightFailures: 2,
  systemStatus: "DEGRADED",
  nightFight: {
    status: "LOCKING",
    eligiblePlayers: 764,
    expectedMatches: 382,
    unmatchedPlayers: 0,
    lockedLoadouts: 711,
    lockedStakes: 711,
    matchmakingAt: hoursAgo(-4),
    simulationStatus: "PENDING",
    settlementStatus: "PENDING",
  },
  alerts: MOCK_ALERTS,
};

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------

export const MOCK_AUDIT: AuditEvent[] = [
  {
    id: "aud_1",
    adminId: "adm_1",
    adminName: "ops.lead",
    action: "ADMIN_INVITE_WAITLIST",
    targetType: "waitlist",
    targetId: "batch:25",
    reason: "Weekly capacity top-up",
    reference: null,
    requestId: "req_9f1a",
    createdAt: hoursAgo(6),
  },
  {
    id: "aud_2",
    adminId: "adm_2",
    adminName: "risk.analyst",
    action: "ADMIN_SUSPEND_USER",
    targetType: "user",
    targetId: "usr_10017",
    reason: "Multiple account abuse investigation",
    reference: "CASE-1928",
    requestId: "req_9f2b",
    createdAt: hoursAgo(11),
  },
  {
    id: "aud_3",
    adminId: "adm_3",
    adminName: "finance.ops",
    action: "ADMIN_APPROVE_WITHDRAWAL",
    targetType: "withdrawal",
    targetId: "wd_10031_0",
    reason: "KYC verified, normal pattern",
    reference: null,
    requestId: "req_9f3c",
    createdAt: hoursAgo(26),
  },
];
