/**
 * Local mirrors of the shapes in packages/contracts/openapi.yaml.
 * Keep in sync with the contract; the API is not wired yet.
 */

export type AdmissionStatus = "WAITLISTED" | "INVITED" | "ACTIVE" | "SUSPENDED";
export type Currency = "CASH_COINS" | "VOUCHER_COINS";
export type Rarity = "COMMON" | "RARE" | "EPIC" | "LEGENDARY";
export type EquipmentSlot = "HEAD" | "BODY" | "GADGET" | "TACTIC";

export interface Balances {
  cashCoins: number;
  voucherCoins: number;
  /** locked for tonight's fight / pending withdrawals */
  reservedCashCoins: number;
}

export interface PenguinLayer {
  slot: EquipmentSlot;
  /** null => render graceful placeholder */
  assetUrl: string | null;
  itemName: string | null;
}

export interface Stats {
  level: number;
  power: number;
  guard: number;
  speed: number;
  tactics: number;
  combatRating: number;
  xp: number;
}

export interface InventoryItem {
  id: string;
  itemId: string;
  name: string;
  slot: EquipmentSlot;
  rarity: Rarity;
  assetUrl: string | null;
  stats: Partial<Record<"power" | "guard" | "speed" | "tactics", number>>;
  effect: string | null;
  equipped: boolean;
}

export interface MarketItem extends InventoryItem {
  price: number;
  currency: Currency;
  /** stat deltas vs currently equipped item in the same slot */
  comparison: Partial<Record<"power" | "guard" | "speed" | "tactics", number>> | null;
}

export interface FightSummary {
  id: string;
  result: "WIN" | "LOSS" | "DRAW";
  coinsDelta: number;
  xpDelta: number;
  ratingDelta: number;
  foughtAt: string;
}

export type BattlePhase = "PREP" | "LOCKED" | "FIGHTING" | "SETTLED";
export type Readiness = "READY" | "NEEDS_COINS" | "NEEDS_LOADOUT" | "LOCKED";

export interface DailyTaskState {
  key: string;
  title: string;
  description: string;
  reward: { xp?: number; voucherCoins?: number; prepPoints?: number };
  completed: boolean;
  progress: number;
  target: number;
}

export interface PenguinResponse {
  stats: Stats;
  layers: PenguinLayer[];
  loadoutLocked: boolean;
  inventory: InventoryItem[];
}

/** PUT /penguin/loadout body — null clears a slot. */
export interface LoadoutBody {
  headItemId?: string | null;
  bodyItemId?: string | null;
  gadgetItemId?: string | null;
  tacticItemId?: string | null;
}

export interface OpponentIntel {
  combatRatingBand: string;
  commonTactics: string[];
  recentForm: ("W" | "L" | "D")[];
}

export interface BattleTodayResponse {
  phase: BattlePhase;
  countdownSeconds: number;
  eligible: boolean;
  loadoutLocked: boolean;
  stakeCoins: number;
  opponentIntel: OpponentIntel | null;
  latestFight: FightSummary | null;
}

export type FightEventType =
  | "ROUND"
  | "ATTACK"
  | "DEFEND"
  | "COUNTER"
  | "EFFECT"
  | "DAMAGE"
  | "HEAL"
  | "END"
  | "HEAVY_ATTACK"
  | "QUICK_ATTACK"
  | "BLOCK"
  | "DODGE"
  | "SPECIAL"
  | "STUN"
  | "BLEED"
  | "FREEZE"
  | "SHIELD"
  | "RAGE"
  | "FATIGUE";

export type FightActor = "PLAYER" | "OPPONENT" | "SYSTEM";

export interface FightEvent {
  seq: number;
  type: FightEventType;
  actor: FightActor;
  data: {
    amount?: number;
    label?: string;
    crit?: boolean;
    round?: number;
    energyCost?: number;
    playerHp?: number;
    opponentHp?: number;
    playerMaxHp?: number;
    opponentMaxHp?: number;
    playerEnergy?: number;
    opponentEnergy?: number;
  } & Record<string, unknown>;
}

export interface FightDetail {
  summary: FightSummary;
  events: FightEvent[];
  /** why won/lost, counter interactions */
  explanation: string[];
  recommendation: string | null;
  configVersion: string;
}

export interface User {
  id: string;
  username: string;
  createdAt: string;
}

export interface ReferralInfo {
  /** the user's own referral code to share */
  code: string;
  /** signups with this code */
  referredCount: number;
  /** referred users who activated */
  activatedCount: number;
  /** total voucher coins earned from referrals */
  voucherEarned: number;
}

export interface MeResponse {
  user: User;
  admissionStatus: AdmissionStatus;
  walletLinked: boolean;
  referral: ReferralInfo;
}

export interface AdmissionCapacity {
  maxActivePlayers: number;
  activeCount: number;
  capacityFull: boolean;
}

export interface AdmissionPosition {
  status: AdmissionStatus;
  waitlistPosition: number | null;
  inviteExpiresAt: string | null;
}

export interface ActivationResult {
  status: AdmissionStatus;
  credited: { cashCoins: number; voucherCoins: number };
}

export interface HomeResponse {
  balances: Balances;
  stats: Stats;
  layers: PenguinLayer[];
  /** seconds until tonight's fight (00:00 game time) */
  fightCountdownSeconds: number;
  readiness: Readiness;
  dailyPrep: {
    completed: number;
    total: number;
    prepPoints: number;
    prepPointsCap: number;
  };
  marketRefreshSeconds: number;
  admissionStatus: AdmissionStatus;
}

export interface MarketCatalog {
  refreshesAt: string;
  items: MarketItem[];
}

export interface PurchaseResult {
  item: InventoryItem;
  balances: Balances;
}

export interface LedgerEntry {
  id: string;
  currency: Currency;
  /** signed */
  amount: number;
  reason: string;
  createdAt: string;
}

export interface LinkedWallet {
  address: string;
  linkedAt: string;
}

export interface WalletResponse {
  balances: Balances;
  coinsPerUsdt: number;
  withdrawalFeeUsdt: number;
  linkedWallet: LinkedWallet | null;
  deposits: Deposit[];
  withdrawals: Withdrawal[];
  entries: LedgerEntry[];
}

export type DepositStatus = "PENDING" | "CONFIRMING" | "CREDITED" | "REJECTED";

export interface Deposit {
  id: string;
  txHash: string;
  amountUsdt: number | null;
  status: DepositStatus;
  rejectReason: string | null;
  createdAt: string;
}

export type WithdrawalStatus =
  | "REQUESTED"
  | "PENDING_REVIEW"
  | "APPROVED"
  | "BROADCAST"
  | "CONFIRMED"
  | "REJECTED"
  | "CANCELLED";

export interface Withdrawal {
  id: string;
  amountCoins: number;
  amountUsdt: number;
  feeUsdt: number;
  status: WithdrawalStatus;
  txHash: string | null;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  username: string;
  rating: number;
  level: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
  streak: number;
  combatRating: number;
  lastFightId: string | null;
  isCurrentUser?: boolean;
}

export interface LeaderboardResponse {
  entries: LeaderboardEntry[];
  nextCursor: string | null;
}

export type LeaderboardPeriod = "global" | "weekly" | "streak";
