import type {
  Balances,
  DailyTaskState,
  Deposit,
  FightSummary,
  InventoryItem,
  PenguinLayer,
  Stats,
  Withdrawal,
} from "./types";

/**
 * Local mock data for Phase 2 (design system + design lab).
 * No API wiring — later phases swap these for contract-backed calls.
 */

export const mockBalances: Balances = {
  cashCoins: 12400,
  voucherCoins: 860,
  reservedCashCoins: 500,
};

export const mockStats: Stats = {
  level: 12,
  power: 48,
  guard: 36,
  speed: 41,
  tactics: 29,
  combatRating: 1540,
  xp: 620,
};

export const mockLayers: PenguinLayer[] = [
  { slot: "HEAD", assetUrl: "/assets/equipment/head/frost-helm.svg", itemName: "Frost Helm" },
  { slot: "BODY", assetUrl: "/assets/equipment/body/nightmail.svg", itemName: "Nightmail Vest" },
  { slot: "GADGET", assetUrl: "/assets/equipment/gadget/ice-lantern.svg", itemName: "Ice Lantern" },
];

export const mockLayersPartial: PenguinLayer[] = [
  { slot: "HEAD", assetUrl: null, itemName: null },
  { slot: "BODY", assetUrl: "/assets/equipment/body/nightmail.svg", itemName: "Nightmail Vest" },
  { slot: "GADGET", assetUrl: null, itemName: null },
];

export const mockInventory: InventoryItem[] = [
  {
    id: "6f1e2a1e-9b3c-4d1f-a001-000000000001",
    itemId: "6f1e2a1e-9b3c-4d1f-a001-0000000000a1",
    name: "Frost Helm",
    slot: "HEAD",
    rarity: "RARE",
    assetUrl: "/assets/equipment/head/frost-helm.svg",
    stats: { power: 4, guard: 6 },
    effect: null,
    equipped: true,
  },
  {
    id: "6f1e2a1e-9b3c-4d1f-a001-000000000002",
    itemId: "6f1e2a1e-9b3c-4d1f-a001-0000000000a2",
    name: "Nightmail Vest",
    slot: "BODY",
    rarity: "EPIC",
    assetUrl: "/assets/equipment/body/nightmail.svg",
    stats: { guard: 10, speed: 2 },
    effect: "First hit each fight deals 20% reduced damage.",
    equipped: true,
  },
  {
    id: "6f1e2a1e-9b3c-4d1f-a001-000000000003",
    itemId: "6f1e2a1e-9b3c-4d1f-a001-0000000000a3",
    name: "Ice Lantern",
    slot: "GADGET",
    rarity: "LEGENDARY",
    assetUrl: "/assets/equipment/gadget/ice-lantern.svg",
    stats: { tactics: 8, power: 5 },
    effect: "Counters chill the opponent: -3 speed next turn.",
    equipped: true,
  },
  {
    id: "6f1e2a1e-9b3c-4d1f-a001-000000000004",
    itemId: "6f1e2a1e-9b3c-4d1f-a001-0000000000a4",
    name: "Rusty Beakguard",
    slot: "HEAD",
    rarity: "COMMON",
    assetUrl: null,
    stats: { guard: 2 },
    effect: null,
    equipped: false,
  },
];

export const mockTasks: DailyTaskState[] = [
  {
    key: "train_power",
    title: "Cold-weather drills",
    description: "Finish 3 training sets before lock.",
    reward: { xp: 40, prepPoints: 2 },
    completed: true,
    progress: 3,
    target: 3,
  },
  {
    key: "market_scout",
    title: "Scout the night market",
    description: "Inspect 5 catalog items.",
    reward: { voucherCoins: 60, prepPoints: 1 },
    completed: false,
    progress: 2,
    target: 5,
  },
  {
    key: "study_replays",
    title: "Study last night's replays",
    description: "Review 1 fight replay.",
    reward: { xp: 25 },
    completed: false,
    progress: 0,
    target: 1,
  },
];

export const mockFights: FightSummary[] = [
  {
    id: "a1b2c3d4-0000-4000-8000-000000000001",
    result: "WIN",
    coinsDelta: 250,
    xpDelta: 80,
    ratingDelta: 24,
    foughtAt: "2026-08-08T00:00:00Z",
  },
  {
    id: "a1b2c3d4-0000-4000-8000-000000000002",
    result: "LOSS",
    coinsDelta: -500,
    xpDelta: 20,
    ratingDelta: -31,
    foughtAt: "2026-08-07T00:00:00Z",
  },
  {
    id: "a1b2c3d4-0000-4000-8000-000000000003",
    result: "DRAW",
    coinsDelta: 0,
    xpDelta: 35,
    ratingDelta: 3,
    foughtAt: "2026-08-06T00:00:00Z",
  },
];

export const mockLeaderboard = [
  { rank: 1, username: "glacierking", combatRating: 1892, winStreak: 7 },
  { rank: 2, username: "nocturne", combatRating: 1810, winStreak: 3 },
  { rank: 3, username: "snowblind", combatRating: 1754, winStreak: 0 },
  { rank: 4, username: "you", combatRating: 1540, winStreak: 2, isSelf: true },
  { rank: 5, username: "blackice", combatRating: 1498, winStreak: 0 },
] as const;

export const mockDeposits: Deposit[] = [
  {
    id: "d0000000-0000-4000-8000-000000000001",
    txHash: "0x9f2c…a41b",
    amountUsdt: 50,
    status: "PENDING",
    rejectReason: null,
    createdAt: "2026-08-09T12:04:00Z",
  },
  {
    id: "d0000000-0000-4000-8000-000000000002",
    txHash: "0x77de…01c9",
    amountUsdt: 50,
    status: "CONFIRMING",
    rejectReason: null,
    createdAt: "2026-08-09T10:31:00Z",
  },
  {
    id: "d0000000-0000-4000-8000-000000000003",
    txHash: "0x3b90…f7e2",
    amountUsdt: 100,
    status: "CREDITED",
    rejectReason: null,
    createdAt: "2026-08-08T21:12:00Z",
  },
  {
    id: "d0000000-0000-4000-8000-000000000004",
    txHash: "0xc51a…883d",
    amountUsdt: null,
    status: "REJECTED",
    rejectReason: "Transaction not found on BSC.",
    createdAt: "2026-08-08T18:40:00Z",
  },
];

export const mockWithdrawals: Withdrawal[] = [
  {
    id: "w0000000-0000-4000-8000-000000000001",
    amountCoins: 2000,
    amountUsdt: 20,
    feeUsdt: 1,
    status: "REQUESTED",
    txHash: null,
    createdAt: "2026-08-09T13:55:00Z",
  },
  {
    id: "w0000000-0000-4000-8000-000000000002",
    amountCoins: 5000,
    amountUsdt: 50,
    feeUsdt: 1,
    status: "PENDING_REVIEW",
    txHash: null,
    createdAt: "2026-08-09T11:20:00Z",
  },
  {
    id: "w0000000-0000-4000-8000-000000000003",
    amountCoins: 1000,
    amountUsdt: 10,
    feeUsdt: 1,
    status: "APPROVED",
    txHash: null,
    createdAt: "2026-08-09T09:02:00Z",
  },
  {
    id: "w0000000-0000-4000-8000-000000000004",
    amountCoins: 1000,
    amountUsdt: 10,
    feeUsdt: 1,
    status: "BROADCAST",
    txHash: "0x1ab4…c90f",
    createdAt: "2026-08-08T22:48:00Z",
  },
  {
    id: "w0000000-0000-4000-8000-000000000005",
    amountCoins: 3000,
    amountUsdt: 30,
    feeUsdt: 1,
    status: "CONFIRMED",
    txHash: "0x88e0…2d77",
    createdAt: "2026-08-08T01:15:00Z",
  },
  {
    id: "w0000000-0000-4000-8000-000000000006",
    amountCoins: 1000,
    amountUsdt: 10,
    feeUsdt: 1,
    status: "REJECTED",
    txHash: null,
    createdAt: "2026-08-07T19:33:00Z",
  },
  {
    id: "w0000000-0000-4000-8000-000000000007",
    amountCoins: 1500,
    amountUsdt: 15,
    feeUsdt: 1,
    status: "CANCELLED",
    txHash: null,
    createdAt: "2026-08-07T14:10:00Z",
  },
];
