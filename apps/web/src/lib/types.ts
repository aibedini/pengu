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

export type BattlePhase = "PREP" | "PLANNING" | "LOCKED" | "FIGHTING" | "SETTLED";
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
  | "CARD"
  | "EDGE"
  | "FINISHER"
  | "PARRY"
  | "PERK"
  | "JUDGES";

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
  /** fight night (YYYY-MM-DD) */
  night?: string;
  /** other fighter's public card; null when it was not a player */
  opponent?: { username: string; level: number; district: string } | null;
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
  /** True while coins are test money. Show it next to every coin balance. */
  fakeMoneyMode: boolean;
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
  /** display price of one coin in toman */
  coinValueToman: number;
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

// --- Hideout (mafia city core) ---

export type GoodKey = "fish" | "ice" | "pearls" | "contraband" | "arms";
export type RacketKey = Exclude<GoodKey, "fish">;
export type BuildingKey =
  | "headquarters"
  | "stash_house"
  | "fish_market"
  | "racket"
  | "speakeasy"
  | "union_hall"
  | "fixer_office"
  | "smuggler_dock"
  | "night_crew"
  | "cold_storage"
  | "counting_room"
  | "gym"
  | "garage"
  | "armory"
  | "bunker"
  | "law_office"
  | "watchtower"
  | "pawn_shop"
  | "print_shop"
  | "radio_room"
  | "clinic";

export interface BuildingRequirement {
  building: BuildingKey;
  level: number;
}

/** One catalog building as this hideout sees it; costs already include discounts. */
export interface HideoutOption {
  building: BuildingKey;
  name: string;
  description: string;
  effect: string;
  level: number;
  slot: number | null;
  next: { level: number; cost: Record<string, number>; buildSeconds: number } | null;
  requires: BuildingRequirement[];
  missing: BuildingRequirement[];
  needsHeadquarters: boolean;
  /** Research needed before it can be founded. */
  tech: string | null;
  needsTech: boolean;
  /**
   * What the next level adds, from the server's formulas: per-hour production
   * by resource ("fish", racket good, "knowhow"), "storage", "crewCap", "morale".
   */
  gain: Record<string, number>;
}

export type TechBranch = "streets" | "brains" | "docks" | "muscle";

export interface Tech {
  key: string;
  name: string;
  branch: TechBranch;
  /** know-how */
  cost: number;
  description: string;
  effect: string;
  requires: string[];
  missing: string[];
  researched: boolean;
}

export interface HideoutGood {
  key: GoodKey;
  amount: number;
  perHour: number;
}

export interface HideoutBuilding {
  slot: number;
  building: BuildingKey;
  level: number;
}

export interface HideoutQueue {
  slot: number;
  building: BuildingKey;
  targetLevel: number;
  cost: Record<string, number>;
  startedAt: string;
  finishesAt: string;
}

export interface Hideout {
  id: string;
  name: string;
  district: { id: number; name: string; racket: RacketKey };
  serverTime: string;
  capacity: number;
  goods: HideoutGood[];
  buildings: HideoutBuilding[];
  queue: HideoutQueue | null;
  options: HideoutOption[];
  knowhow: { amount: number; perHour: number };
  techs: Tech[];
  /** The home hideout's district is the family's turf-war team. */
  isHome: boolean;
  /** Raids against this hideout are blocked until then. */
  shieldUntil: string | null;
  crew: Crew;
}

export type CrewJob = "fishers" | "runners" | "accountants" | "muscle" | "lookouts" | "shooters" | "bodyguards" | "drivers" | "lawyers";

/** Fighting profile of one crew job (per penguin). */
export interface CrewUnit {
  job: CrewJob;
  attack: number;
  defense: number;
  carry: number;
  building?: BuildingKey;
  perLevel?: number;
}

export interface Crew {
  total: number;
  idle: number;
  /** Housing: 10 + 10 per headquarters level. */
  cap: number;
  /** Percent, 20..150. Scales what fishers, runners and accountants make. */
  morale: number;
  hireFish: number;
  jobs: Record<CrewJob, number>;
  /** Per worker per hour at 100% morale (fishers, runners, accountants). */
  baseYield: Partial<Record<CrewJob, number>>;
  /** How many a building lets you give each fighting job (absent = no limit). */
  unitCaps: Partial<Record<CrewJob, number>>;
  units: CrewUnit[];
  attackPower: number;
  defensePower: number;
  carry: number;
}

export interface RaidTarget {
  hideoutId: string;
  name: string;
  owner: string;
  districtId: number;
  districtName: string;
  headquarters: number;
}

export interface ScoutReport {
  name: string;
  owner: string;
  districtName: string;
  headquarters: number;
  goods: Record<string, number>;
  protected: number;
  muscle: number;
  lookouts: number;
  defensePower: number;
  shieldUntil: string | null;
  units?: Record<string, number>;
  buildings?: Record<string, number>;
  research?: string[];
  sabotagedUntil?: string;
}

export type SpyMissionKey = "scout" | "deep" | "sabotage";

export interface SpyMission {
  key: SpyMissionKey;
  fish: number;
  lookouts: number;
  oddsPct: number;
  radioRoom: number;
  lost: number;
}

export interface ScoutResult {
  id: string;
  hideoutId: string;
  mission: SpyMissionKey;
  success: boolean;
  report: ScoutReport | null;
  createdAt: string;
}

export interface RaidResult {
  won: boolean;
  chance: number;
  attackPower: number;
  defensePower: number;
  loot: Record<string, number>;
  muscleLost: number;
  defenderLost: number;
}

export interface RaidLogEntry {
  id: string;
  role: "attacker" | "defender";
  opponent: string;
  hideoutName: string;
  /** From this player's side. */
  won: boolean;
  attackPower: number;
  defensePower: number;
  loot: Record<string, number>;
  muscleLost: number;
  createdAt: string;
}

export interface RaidBoard {
  headquarters: number;
  muscle: number;
  lookouts: number;
  attackPower: number;
  defensePower: number;
  protected: number;
  nextRaidAt: string | null;
  shieldUntil: string | null;
  canRaid: boolean;
  minHeadquarters: number;
  scoutFish: number;
  missions: SpyMission[];
  radioRoom: number;
  targets: RaidTarget[];
  raids: RaidLogEntry[];
  scoutReports: ScoutResult[];
}

export interface HideoutSummary {
  id: string;
  name: string;
  districtId: number;
  districtName: string;
  racket: RacketKey;
  isHome: boolean;
  active: boolean;
  headquarters: number;
  selectedAt: string;
}

export interface Expansion {
  hideouts: HideoutSummary[];
  max: number;
  canFound: boolean;
  minHeadquarters: number;
  tech: string;
  /** "racket" means the active hideout's district good. */
  cost: Record<string, number>;
  transferFeePct: number;
}

export type FavorKey = "tribute" | "shield" | "recruits";

export interface Godfather {
  night: string | null;
  districtId: number | null;
  districtName: string | null;
  eligible: boolean;
  claimed: FavorKey | null;
  favors: { key: FavorKey; name: string; description: string }[];
}

export interface MentorStep {
  key: string;
  title: string;
  line: string;
  goal: string;
  href: string;
  rewardFish: number;
  rewardXp: number;
  done: boolean;
  claimed: boolean;
}

export interface Mentor {
  step: number;
  finished: boolean;
  current: MentorStep | null;
  ready: boolean;
  steps: MentorStep[];
}

export interface HideoutCatalog {
  version: string;
  buildings: {
    key: BuildingKey;
    name: string;
    description: string;
    effect: string;
    requires: BuildingRequirement[];
    /** cost under "racket" means the district's racket good */
    levels: { level: number; cost: Record<string, number>; buildSeconds: number }[];
  }[];
}

// --- Turf wars ---

export interface DistrictStanding {
  id: number;
  name: string;
  racket: RacketKey;
  x: number;
  y: number;
  families: number;
  nightsWon: number;
  lockedTonight: number;
}

export interface TurfResult {
  night: string;
  districtId: number;
  districtName: string;
  fighters: number;
  wins: number;
  draws: number;
  losses: number;
  scoreMilli: number;
  rank: number;
  won: boolean;
  pot: number;
  payoutEach: number;
  settledAt: string;
}

export type TurfOutcome = "WON" | "LOST" | "REFUNDED";

export interface TurfResponse {
  nextNight: string;
  stakeCoins: number;
  fightStakeCoins: number;
  houseCutPct: number;
  coinValueToman: number;
  districts: DistrictStanding[];
  lastWar: TurfResult[];
  me: {
    districtId: number;
    moveAvailableAt: string | null;
    latest: {
      night: string;
      districtId: number;
      stake: number;
      outcome: TurfOutcome | null;
      payout: number;
    } | null;
  };
}

// --- Social ---

export interface ChatMessage {
  id: number;
  from: string;
  mine: boolean;
  body: string;
  createdAt: string;
  read: boolean;
}

export interface Conversation {
  peer: string;
  lastBody: string;
  lastMine: boolean;
  lastAt: string;
  unreadCount: number;
}

export type NotificationKind =
  | "message"
  | "build_complete"
  | "fight_result"
  | "turf_result"
  | "achievement"
  | "streak"
  | "trade_sold"
  | "mentor"
  | "raided"
  | "scout_caught"
  | "sabotaged"
  | "opponent_ready"
  | "rivalry_request"
  | "rivalry_accepted"
  | "season_reward"
  | "family_request"
  | "family_joined"
  | "family_kicked"
  | "family_help"
  | "friend_followed"
  | "bounty_placed"
  | "bounty_claimed"
  | "bounty_paid"
  | "bounty_expired"
  | "bounty_defended"
  | "family_jailed"
  | "heist_planned"
  | "heist_done"
  | "bailed"
  | "admin_gift"
  | "muted"
  | "renamed_by_admin"
  | "family_kicked_admin"
  | "lock_soon"
  | "storage_full"
  | "energy_full"
  | "streak_risk"
  | "chest_ready"
  | "boss_spawned"
  | "boss_defeated"
  | "pact_request"
  | "pact_accepted"
  | "pact_ended"
  | "expedition_back"
  | "comeback_gift";

export type RivalryStatus = "PENDING" | "ACCEPTED" | "DECLINED" | "USED" | "EXPIRED";

export interface Rivalry {
  id: string;
  challenger: string;
  target: string;
  fightId: string;
  status: RivalryStatus;
  night: string | null;
  createdAt: string;
  /** true when someone asked you for a rematch */
  incoming: boolean;
}

export interface LiveDistrict {
  districtId: number;
  name: string;
  fighters: number;
  frontLine: number;
  fought: number;
  wins: number;
  draws: number;
  losses: number;
  weightMilli: number;
}

export interface TurfLive {
  night: string;
  settled: boolean;
  districts: LiveDistrict[];
  weeklyHolder: { districtId: number; nightsWon: number } | null;
}

export interface GameNotification {
  id: number;
  kind: NotificationKind;
  payload: Record<string, unknown>;
  createdAt: string;
  read: boolean;
}

export interface UnreadCounts {
  messages: number;
  notifications: number;
}

// --- Progress ---

export interface Rank {
  key: "associate" | "soldier" | "capo" | "consigliere" | "underboss" | "boss" | "godfather";
  title: string;
  minLevel: number;
}

export interface Streak {
  current: number;
  best: number;
  claimedToday: boolean;
  nextDay: number;
  nextFish: number;
  nextXp: number;
  lastDay: string | null;
  /** missed a day: starts again at day 1 */
  broken?: boolean;
  /** server reward schedule for this 7-day block */
  week?: { day: number; fish: number; xp: number }[];
  /** streak freezes held, max, and how many the next claim uses for missed days */
  freezes?: number;
  maxFreezes?: number;
  freezeNeeded?: number;
}

export interface VacationState {
  active: boolean;
  minDays: number;
  maxDays: number;
  startsAt?: string;
  endsAt: string | null;
  nextAllowedAt: string | null;
}

export interface ProgressResponse {
  level: number;
  xp: number;
  levelXp: number;
  nextLevelXp: number;
  rank: Rank;
  nextRank: Rank | null;
  streak: Streak;
  achievements: {
    key: string;
    title: string;
    description: string;
    rewardXp: number;
    rewardFish: number;
    unlockedAt: string | null;
    /** progress towards it; have is capped at need */
    have?: number;
    need?: number;
  }[];
}

// --- District works ---

export interface DistrictWorks {
  districtId: number;
  districtName: string;
  racket: RacketKey;
  level: number;
  maxLevel: number;
  progress: number;
  nextCost: number | null;
  bonusPct: number;
  nextBonusPct: number;
  myFish: number;
  topDonors: { username: string; fish: number }[];
}

// --- Goods market ---

export interface TradeOffer {
  id: string;
  seller: string;
  good: RacketKey;
  quantityTotal: number;
  quantityLeft: number;
  /** fish per unit */
  priceFish: number;
  status: "OPEN" | "FILLED" | "CANCELLED";
  createdAt: string;
  mine: boolean;
}

export interface TradeBook {
  good: RacketKey;
  feePct: number;
  offers: TradeOffer[];
  mine: TradeOffer[];
}

// ---------- Fight build (engine v2) ----------

export type FightCard = "RUSH" | "GUARD" | "FEINT";

export interface FightBuild {
  power: number;
  guard: number;
  speed: number;
  tactics: number;
  plan: [FightCard, FightCard, FightCard];
  finisher: string;
  perks: string[];
}

export interface FightBuildState {
  build: FightBuild;
  saved: boolean;
  locked: boolean;
  level: number;
  perkSlots: number;
  maxHp: number;
  rules: {
    budget: number;
    statMin: number;
    statMax: number;
    cards: FightCard[];
    triggers: string[];
    perks: string[];
    version: string;
  };
  /** new-fighter ladder: FEINT, then every finisher, unlocked by street fights */
  unlocks: { key: "FEINT" | "FINISHERS"; unlocked: boolean; progress: number; target: number }[];
}

export interface OpponentCardInfo {
  username: string;
  level: number;
  rating: number;
  district: string;
  power: number;
  guard: number;
  speed: number;
  tactics: number;
  maxHp: number;
  perks: string[];
  finisher: string;
  recentPlans: [FightCard, FightCard, FightCard][];
}

export interface TeamPair {
  username: string;
  opponentName: string;
  opponentDistrict: string;
}

export interface OpponentResponse {
  status: "WAITING" | "READY";
  pairsAt?: string;
  locksAt?: string;
  night?: string;
  opponent?: OpponentCardInfo;
  team: TeamPair[];
}

export interface FightWhatIf {
  phase: number;
  card: FightCard;
  winRate: number;
  delta: number;
}

export interface FightAnalysis {
  runs: number;
  baseline: number;
  whatIfs: FightWhatIf[];
  best: FightWhatIf | null;
}

export interface LeaguePlacement {
  league: "STREET" | "ALLEY" | "DISTRICT" | "CITY" | "GODFATHER";
  division: number;
  nextAt: number;
  floorAt: number;
  godfather: boolean;
}

export interface SeasonStanding {
  username?: string;
  points: number;
  wins: number;
  losses: number;
  draws: number;
  rank: number;
}

export interface SeasonResponse {
  season: number;
  startsOn: string;
  endsOn: string;
  nightsLeft: number;
  me: SeasonStanding;
  placement: LeaguePlacement;
  top: (SeasonStanding & { username: string; placement: LeaguePlacement })[];
  /** what closing the season tonight would pay; null until 5 fights */
  ifEndedNow: SeasonRewardPreview | null;
  fightsToQualify: number;
  /** past seasons, newest first: badges and claimable rewards */
  rewards: SeasonReward[];
  /** base reward per league (division 3) */
  rewardTable: { league: string; fish: number; xp: number }[];
}

export interface SeasonRewardPreview {
  fish: number;
  xp: number;
  /** league key, or TOP10 */
  badge: string;
}

export interface SeasonReward extends SeasonRewardPreview {
  season: number;
  league: string;
  division: number;
  rank: number;
  points: number;
  claimedAt: string | null;
}

export interface StreetFightRow {
  id: string;
  ghostName: string;
  result: "WIN" | "LOSS" | "DRAW";
  fish: number;
  xp: number;
  createdAt: string;
}

export interface StreetBoard {
  ticketsLeft: number;
  ticketsMax: number;
  recent: StreetFightRow[];
}

export interface StreetFightResult {
  id: string;
  result: "WIN" | "LOSS" | "DRAW";
  fish: number;
  xp: number;
  ticketsLeft: number;
  ghost: { username: string; level: number };
  exchanges: number;
  events: FightEvent[];
  /** ladder steps this fight unlocked */
  unlocked: ("FEINT" | "FINISHERS")[];
}

export interface SandboxResult {
  dummy: string;
  runs: number;
  winRate: number;
  drawRate: number;
  runsLeft: number;
  sampleResult: "WIN" | "LOSS" | "DRAW";
  events: FightEvent[];
  exchanges: number;
}

/** GET /battle/fights/{id}/verify: what a player needs to re-run a fight. */
export interface FightVerification {
  fightId: string;
  night: string;
  configVersion: string;
  /** 64-bit seed as a decimal string */
  seed: string;
  inputs: Record<string, unknown>;
  secretHash: string | null;
  /** null until every fight of the night is done */
  secret: string | null;
  playerA: string;
  playerB: string;
  mySide: "PLAYER" | "OPPONENT";
  seedMatches: boolean | null;
}

/** What the in-browser engine (public/verify/fight.wasm) returns. */
export interface LocalReplay {
  engineVersion: string;
  versionMatches: boolean;
  hashMatches: boolean | null;
  seedMatches: boolean | null;
  result: "WIN" | "LOSS" | "DRAW";
  exchanges: number;
  hpA: number;
  hpB: number;
  events: { seq: number; type: string; actor: string; data: Record<string, unknown> }[];
  error?: string;
}

export interface MissionState {
  key: string;
  period: "DAILY" | "WEEKLY";
  target: number;
  fish: number;
  xp: number;
  progress: number;
  claimed: boolean;
  /** finished and not claimed yet */
  ready: boolean;
  resetsAt: string;
}

export interface MissionBoard {
  daily: MissionState[];
  weekly: MissionState[];
  chest: MissionState;
}

/** One suggestion of GET /todo ("what now?"). Text comes from todoText in fa.ts by key. */
export interface TodoItem {
  key: string;
  href: string;
  count?: number;
  urgent: boolean;
}

/** GET /tutorial */
export interface TutorialState {
  done: boolean;
  tries: number;
  nonnoPlan: FightCard[];
  rewardFish: number;
  rewardXp: number;
}

/** POST /tutorial/fight */
export interface TutorialFight {
  result: "WIN" | "LOSS" | "DRAW";
  phasesWon: number;
  nonnoPlan: FightCard[];
  events: FightEvent[];
  hpA: number;
  hpB: number;
  exchanges: number;
  done: boolean;
  rewardFish: number;
  rewardXp: number;
}

/** Player-made families («باند» on screen). */
export type FamilyRole = "BOSS" | "UNDERBOSS" | "RECRUITER" | "DIPLOMAT" | "MEMBER";
export type FamilyPerm = "requests" | "kick" | "settings" | "roles" | "pacts";

export interface FamilySummary {
  id: string;
  name: string;
  tag: string;
  districtId: number;
  districtName: string;
  open: boolean;
  motto: string;
  members: number;
  maxMembers: number;
  weekScore: number;
  requested: boolean;
}

export interface FamilyMember {
  username: string;
  role: FamilyRole;
  level: number;
  weekScore: number;
  joinedAt: string;
  me: boolean;
}

export interface FamilyHelpRequest {
  id: string;
  username: string;
  building: string;
  level: number;
  finishesAt: string;
  helps: number;
  maxHelps: number;
  mine: boolean;
  helped: boolean;
}

export interface MyFamily {
  family: FamilySummary | null;
  role?: FamilyRole;
  members: FamilyMember[];
  requests: { username: string; level: number; createdAt: string }[];
  help: FamilyHelpRequest[];
  helpsToday: number;
  helpRewardsPerDay: number;
  helpRewardFish: number;
  rank: number;
  canFound: boolean;
  foundLevel: number;
  myRequests: string[];
  perms?: FamilyPerm[];
  pacts?: FamilyPact[];
}

export interface FamilyPact {
  id: string;
  family: { id: string; name: string; tag: string };
  status: "PENDING" | "ACTIVE";
  incoming: boolean;
  since: string;
}

export interface FamilyBlocks {
  week: string;
  blocks: { block: number; family: { id: string; name: string; tag: string } | null; mine: boolean }[];
  held: number;
  fishPerBlock: number;
  claimedToday: boolean;
  changesAt: string;
}

export interface FamilyChatMessage {
  id: number;
  from: string;
  body: string;
  mine: boolean;
  createdAt: string;
}

/** A player's public card (friends, rivals, /players/{username}). */
export interface PlayerCard {
  username: string;
  level: number;
  districtId: number;
  districtName: string;
  familyTag: string | null;
  familyName: string | null;
  seasonPoints: number;
  league: string;
  division: number;
  activeToday: boolean;
}

export interface HeadToHead {
  wins: number;
  losses: number;
  draws: number;
}

export interface FriendRow extends PlayerCard {
  mutual: boolean;
  since: string;
  h2h: HeadToHead;
}

export interface RivalRow extends PlayerCard {
  h2h: HeadToHead;
  lastNight: string;
  following: boolean;
}

export interface FriendsResponse {
  friends: FriendRow[];
  rivals: RivalRow[];
  followers: number;
  max: number;
}

export interface PlayerResponse {
  player: PlayerCard;
  h2h: HeadToHead;
  following: boolean;
  followsMe: boolean;
  me: boolean;
  nightWins: number;
  nightFights: number;
  /** open bounty fish on this player's head */
  bounty: number;
  /** the viewer may put a bounty on this player */
  canBounty: boolean;
  style: PlayerStyle;
  title?: PlayerTitle | null;
}

// --- Bounties («جایزه روی سر») ---

export interface BountyBoardRow extends PlayerCard {
  fish: number;
  bounties: number;
  expiresAt: string;
  triedToday: boolean;
  canHunt: boolean;
}

export interface MyBounty {
  id: string;
  target: string;
  fish: number;
  status: "OPEN" | "CLAIMED" | "EXPIRED";
  hunter: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface BountyTarget extends PlayerCard {
  /** you already have an open bounty on them */
  open: boolean;
}

export interface BountiesResponse {
  board: BountyBoardRow[];
  mine: MyBounty[];
  targets: BountyTarget[];
  onMe: number;
  placeLeft: number;
  claimsLeft: number;
  ticketsLeft: number;
  rules: { minFish: number; maxFish: number; hours: number; cutPct: number; placePerDay: number; claimsPerDay: number };
}

export interface HuntResult {
  /** the street fight, for sharing */
  id: string;
  result: "WIN" | "LOSS" | "DRAW";
  /** bounty fish taken, after the cut */
  bounty: number;
  fish: number;
  xp: number;
  ticketsLeft: number;
  target: { username: string; level: number };
  exchanges: number;
  events: FightEvent[];
  unlocked: ("FEINT" | "FINISHERS")[];
}

// --- Cosmetics, invite ladder and share cards ---

/** What a player wears on their card. Looks only, never fight power. */
export interface PlayerStyle {
  frame: string | null;
  nameColor: string | null;
}

export interface Cosmetic {
  key: string;
  kind: "FRAME" | "COLOR";
  source: "invite" | "season" | "event" | "vip";
  owned: boolean;
}

export interface CosmeticsResponse {
  cosmetics: Cosmetic[];
  style: PlayerStyle;
}

export interface InviteTier {
  need: number;
  fish: number;
  cosmetic: string;
  reached: boolean;
  claimed: boolean;
}

export interface InvitedFriend {
  username: string;
  level: number;
  joined: string;
  active: boolean;
  linked: boolean;
}

export interface InviteResponse {
  code: string;
  friends: InvitedFriend[];
  active: number;
  tiers: InviteTier[];
  claimableFish: number;
  canClaim: boolean;
  rules: { activeLevel: number; starLevel: number; fishLevel5: number; fishLevel10: number };
}

export type ShareKind = "night" | "street" | "player";

export interface ShareCard {
  kind: ShareKind;
  payload: Record<string, unknown>;
  username: string;
  referralCode: string;
  createdAt: string;
  style: PlayerStyle;
}

// --- Crime jobs, heat and jail ---

export interface CrimeJob {
  key: string;
  chapter: number;
  energy: number;
  fishMin: number;
  fishMax: number;
  goods: Record<string, number> | null;
  xp: number;
  heat: number;
  chance: number;
  wins: number;
  mastered: boolean;
}

export interface CrimeChapter {
  n: number;
  minLevel: number;
  rewardFish: number;
  rewardGoods: Record<string, number>;
  unlocked: boolean;
  done: boolean;
  jobs: CrimeJob[];
}

export interface JobsResponse {
  energy: number;
  maxEnergy: number;
  nextEnergyAt: string | null;
  heat: number;
  bustPct: number;
  jailUntil: string | null;
  bail: number;
  chapters: CrimeChapter[];
  familyJailed: { username: string; jailUntil: string; bail: number }[];
  mastery: number;
}

export interface JobResult {
  outcome: "SUCCESS" | "FAIL" | "BUSTED";
  fish: number;
  goods: Record<string, number>;
  xp: number;
  energy: number;
  heat: number;
  jailUntil: string | null;
  wins: number;
  mastered: boolean;
  chapterDone: number;
  chapterFish: number;
  chapterGoods: Record<string, number>;
}

// --- Family heists ---

export type HeistRole = "DRIVER" | "MUSCLE" | "LOOKOUT";

export interface HeistKind {
  key: string;
  seats: Record<HeistRole, number>;
  hours: number;
  diff: number;
  fish: number;
  goods: Record<string, number>;
}

export interface Heist {
  id: string;
  kind: string;
  status: "PLANNING" | "RUNNING" | "DONE" | "CANCELLED";
  createdAt: string;
  startedAt: string | null;
  endsAt: string | null;
  chance: number;
  success: boolean | null;
  loot: { each: Record<string, number>; crew: number } | null;
  crew: { username: string; role: HeistRole; power: number; me: boolean }[];
}

export interface HeistResponse {
  heist: Heist | null;
  kinds: HeistKind[];
  officer: boolean;
  nextStartAt: string | null;
  myPower: Record<HeistRole, number>;
}

// --- Timed events ---

export interface GameEvent {
  id: string;
  kind: "street_fish" | "job_fish" | "heist_loot" | "bounty_hunt";
  title: string;
  multiplier: number;
  goal: number;
  startsAt: string;
  endsAt: string;
  state: "UPCOMING" | "RUNNING" | "ENDED";
  points: number;
  rank: number;
  players: number;
  claimedAt: string | null;
  canClaim: boolean;
}

export interface EventsResponse {
  events: GameEvent[];
  rewards: { goalFish: number; goalCosmetic: string; topN: number; topFish: number; topCosmetic: string };
}

// --- Season pass, speed-ups and VIP (coins buy looks and time only) ---
export interface PassReward {
  fish?: number;
  goods?: Partial<Record<"fish" | "ice" | "pearls" | "contraband", number>>;
  cosmetic?: string;
}

export interface PassTier {
  tier: number;
  free: PassReward;
  premium?: PassReward;
}

export interface PassResponse {
  season: number;
  endsOn: string;
  points: number;
  tier: number;
  perTier: number;
  maxTier: number;
  premium: boolean;
  price: number;
  claimedFree: number;
  claimedPremium: number;
  todayPoints: number;
  dailyCap: number;
  nightPoints: number;
  earn: Record<string, number>;
  tiers: PassTier[];
}

export interface SpeedupQuote {
  build: { id: string; building: string; targetLevel: number; finishesAt: string } | null;
  secondsLeft?: number;
  price: number;
  vip: boolean;
}

export interface VipResponse {
  active: boolean;
  until: string | null;
  price: number;
  days: number;
  speedupPercent: number;
  cosmetics: string[];
}

// --- Outside notifications (bot chats and browser push) ---

export type NotifyChannel = "telegram" | "bale";

export interface NotifySettings {
  channels: Record<NotifyChannel, { available: boolean; linked: boolean; botName: string }>;
  push: { available: boolean; publicKey: string; devices: number };
  muted: boolean;
  quiet: boolean;
}

// --- Computer enemies: street gangs and the weekly district boss ---

export interface NPCResult {
  won: boolean;
  chance: number;
  attackPower: number;
  defensePower: number;
  loot: Partial<Record<GoodKey, number>>;
  crewLost: number;
}

export interface GangsResponse {
  level: number;
  maxLevel: number;
  wins: number;
  fights: number;
  attackPower: number;
  carry: number;
  lootPct: number;
  cleared: boolean;
  nextAt: string | null;
  restMinutes: number;
  winLossPct: number;
  loseLossPct: number;
  defensePower?: number;
  chance?: number;
  loot?: Partial<Record<GoodKey, number>>;
}

export interface BossResponse {
  boss: { id: number; kind: string; districtId: number; week: string; endsAt: string; maxHp: number; hp: number; defeatedAt: string | null };
  board: { username: string; damage: number; hits: number; reward: number | null }[];
  me: { damage: number; hits: number; reward: number | null };
  hitsLeft: number;
  hitsPerDay: number;
  hitFish: number;
  attackPower: number;
  bossPct: number;
  pot: number;
}

export type RankBoardKey = "raiders" | "builders" | "gangs" | "boss" | "donors" | "families";

export interface RankEntry {
  rank: number;
  name: string;
  tag?: string;
  value: number;
  isMine?: boolean;
}

export interface RankingsResponse {
  board: RankBoardKey;
  entries: RankEntry[];
  me: RankEntry | null;
  resetsAt: string | null;
  total: number;
}

export interface ChestReward {
  rarity: "common" | "good" | "rare" | "legend";
  goods: Record<string, number>;
  xp: number;
  cosmetic: string | null;
}

export interface ChestState {
  ready: boolean;
  today: ChestReward | null;
  nextAt: string;
}

export interface ExpeditionDest {
  key: string;
  minutes: number;
  minLevel: number;
  xp: number;
  locked: boolean;
  fish: number;
  racket: number;
  rare: number;
  rareFind: boolean;
}

export interface ExpeditionReward {
  goods: Record<string, number>;
  xp: number;
  cosmetic: string | null;
}

export interface Expedition {
  id: string;
  dest: string;
  startedAt: string;
  endsAt: string;
  back: boolean;
  story: number;
  reward: ExpeditionReward | null;
  claimedAt: string | null;
}

export interface ExpeditionsResponse {
  destinations: ExpeditionDest[];
  current: Expedition | null;
  history: Expedition[];
  level: number;
}

export interface PlayerTitle {
  kind: "champion" | "podium";
  season: number;
}

/** What chat shows next to a sender: frame, name colour and title. */
export interface ChatLook {
  frame: string | null;
  nameColor: string | null;
  title?: PlayerTitle;
}

export interface FameEntry {
  rank: number;
  username: string;
  value: number;
  league?: string;
}

export interface HallOfFame {
  seasons: { season: number; closedAt: string; top: FameEntry[] }[];
  titles: FameEntry[];
  bestStreaks: FameEntry[];
  raidKings: FameEntry[];
  bossSlayers: FameEntry[];
}
