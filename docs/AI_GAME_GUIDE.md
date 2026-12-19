# Pengu: the complete guide for AI agents

This is the single document an AI (ChatGPT, Claude, Gemini, Codex, Cursor or any other) must read
before designing or building any screen of Pengu. It explains the game world, every system, every
number, every endpoint and every rule the UI must respect. Read the whole file. When this guide and
the code disagree, the code and `packages/contracts/openapi.yaml` win. Report the difference and do
not invent a third version.

Last full review: 2026-12-05 (after PRs #12 and #13, plus the Persian UI).

**The game UI is Persian (فارسی), right-to-left.** Every word a player sees is Persian, written the
way a friendly person talks. Before you write a single label, read section 13. It is as binding as
the ten rules below.

---

## 0. Ten rules you must never break

1. **The server decides everything.** Fight results, raid results, loot, costs, timers, production,
   rewards and rankings come from the API. The client only sends *intent* ("build this", "raid that")
   and *displays* what the server returns. Never compute a result locally and show it as real.
2. **Coins are real money.** 1 coin = 1,000 toman (`coinValueToman` in `/wallet` and `/turf`). Coins
   only move in the night fight, the turf war, activation, deposits and withdrawals, and players
   may *spend* them (always through the ledger) on looks and time only: cosmetic items, the gold
   season pass, VIP and build speed-ups. No building, research, crew, raid, trade, favour, mission
   or achievement ever gives, takes or converts coins, and nothing coins buy changes fight power
   (no second build queue, no energy, no stats). Never write UI copy that suggests otherwise (no
   "buy coins with fish", no "win coins in a raid", no "VIP hits harder").
3. **Buildings and research never change fight power.** They affect goods only. Do not show "+5%
   attack" or anything like it on a building.
4. **Only call endpoints that exist** in `packages/contracts/openapi.yaml`. If a screen needs data
   that no endpoint returns, stop and ask for an endpoint. Do not fake it with mock data in
   production code.
5. **Never trust the client clock for game logic.** Use the server's `serverTime`, `finishesAt`,
   `countdownSeconds` and similar fields. A local ticking clock is fine for *display*, starting from
   the server value.
6. **Amounts are whole integers** in API responses (goods, fish, coins, know-how). The database
   stores milli-units, but you never see them. Never show decimals for goods.
7. **Errors come as `{ "code": "...", "message": "..." }`.** Branch on `code`, never on `message`.
   HTTP 401 means "not logged in": send the player to `/dev-login` (test build) or the login screen.
8. **Use the existing design system** (`apps/web/src/components/ui/*` and the tokens in
   `apps/web/src/app/globals.css`). No raw hex colours, no new UI libraries, no new fonts.
9. **Do not copy Ikariam or any other game.** Pengu borrows *mechanics* only. Never use Ikariam
   (Gameforge) names, art, icons, text or layouts. All names in this guide are Pengu's own.
10. **Fake-money mode is on** (`FAKE_MONEY_MODE=true`). There is no real payment gateway. Real-money
    staking is legally risky in Iran; never add a toman payment flow without the owner's explicit
    decision and legal advice.

---

## 1. The world and tone

**Pengu** is a realistic crime city where every inhabitant is a penguin. There are no islands, no
sea map and no fantasy. It is one frozen city split between mafia families.

- The **player** is the boss of a young family. They start with one hideout called *Safehouse*
  and 500 fish.
- The city has **four districts**. Each one controls one racket (one good):

| id | District | Racket good |
|---|---|---|
| 1 | Old Quarter | ice |
| 2 | Pearl Row | pearls |
| 3 | Dockside | contraband |
| 4 | Iron Yard | arms |

- **District = team.** Every family in a district fights as one team in the nightly turf war,
  shares a district chat room and pays into the same district works.
- **Mafia ranks** by level: Associate (1), Soldier (3), Capo (6), Consigliere (10), Underboss (15),
  Boss (20), Godfather (30). Level = 1 + floor(sqrt(XP / 40)).
- **The mentor** is *Nonno Frost* in code and **عمو یخی** on screen, an old consigliere who teaches
  new bosses through ten missions.

**Tone of copy:** the UI language is **Persian**, in a warm, everyday, spoken voice (محاوره‌ای). It
should feel like a friend explaining the game, never like a form, a bank or a translation. A child
and a grandparent must both understand every line. Examples already in the app: «از مخفیگاه رقیب‌ها
جنس بدزد. سکه هیچ‌وقت دزدیده نمی‌شه.»، «پدرخوانده رفیقاش رو یادش نمی‌ره»، «قلدرهات بیرونش کردن».
Avoid emoji in copy. Use «!» only on wins and warm moments. Full rules in section 13.

**Visual style:** dark, icy, neo-noir, mobile-first. Ice blue is the accent, gold is for coins and
combat red is for fights and raids.

---

## 2. Glossary

| Term | Meaning |
|---|---|
| **Coin** (Cash coin) | Real-money unit, 1 coin = 1,000 toman. Shown in gold (`text-cash-coin`). Withdrawable. |
| **Voucher coin** | Gift coin from activation, referrals and tasks. Spendable in the night market only. Never withdrawable, never staked, never transferred. Shown in silver (`text-voucher`). |
| **Fish** | Street currency of the hideout game. Pays for buildings, crew, scouting, trade, donations and expansion. **Not money.** |
| **Goods** | fish + the four racket goods (ice, pearls, contraband, arms). `GoodKey`. Racket goods = `RacketKey`. |
| **Know-how** | Research points made by the counting room and accountants. No storage cap. Not tradeable. |
| **Hideout** | A family base: 12 lots (slots 0–11), buildings, goods, crew. Slot 0 is always Headquarters. |
| **Home hideout** | The first hideout. Its district is the family's turf team and chat room. |
| **Active hideout** | The hideout the player is working in now (the last one selected). Every `/hideout`, crew, trade, works and raid call uses it. |
| **Crew** | Penguins living in a hideout. Hired with fish and given jobs. |
| **Morale** | Crew satisfaction in percent (20–150). It scales what fishers, runners and accountants produce. |
| **Muscle / Lookouts** | Crew jobs for raiding/defending and for scouting. |
| **Turf war** | Nightly team battle between districts for coins. |
| **Godfather favour** | A daily perk for fighters of the district that holds the city. |
| **District works** | A shared district project funded with fish that boosts the district good for everyone. |
| **Penguin** | The player's fighter: stats, equipment, stance. Separate from the hideout. |

---

## 3. A player's day (the core loop)

1. **Open the app → Home.** See the countdown to the midnight fight, readiness, daily prep, the
   mentor card, quick links and the night market.
2. **Claim the daily streak.** The reward grows each day: 100 fish on day 1, +50 per day until day 7,
   and day 7 adds +300 fish and +40 XP.
3. **Hideout.** Collect goods, which accrue lazily and tick up live. Start one construction at a
   time.
4. **Crew.** Hire penguins and give them jobs.
5. **Research.** Spend know-how to unlock buildings and bonuses.
6. **Goods market.** Buy the goods your district does not make and sell yours.
7. **City.** Donate to the district works, check the godfather favour, see the map and last night's
   war.
8. **Raids.** Scout and raid rival districts for goods.
9. **Penguin and night market.** Equip items for tonight's fight.
10. **Inbox.** Use DMs, the district chat and alerts.
11. **22:00 (game time) planning night.** Each eligible fighter escrows 100 coins for their own
    fight and 20 coins for their district, and opponents are fixed (rival districts preferred).
    Everyone sees their opponent (`/battle/opponent`) and can change their plan until 23:55.
12. **23:55 build lock.** Builds are frozen (`night_builds`) for the fight.
13. **00:00 fight.** Deterministic simulation of the fixed pairs and settlement. The next morning
    the results are in Battle, City and alerts, with a "what if" analysis per fight.

Game time zone: `GAME_TIMEZONE` (default UTC). Pairing: `PAIRING_TIME` 22:00. Build lock:
`LOADOUT_LOCK_TIME` 23:55. Fight: `FIGHT_TIME` 00:00.

---

## 4. Money: coins, the ledger and the night

All coin changes go through an append-only double-entry ledger with idempotency keys. The UI
never changes balances itself: re-fetch `/wallet` or `/home` after any money action.

| Setting | Default | Meaning |
|---|---|---|
| ACTIVATION_DEPOSIT_USDT | 10 | Deposit needed to activate an INVITED account |
| ACTIVATION_CASH_COINS | 1000 | Coins credited on activation |
| ACTIVATION_VOUCHER_COINS | 500 | Voucher coins credited on activation |
| FIGHT_STAKE_COINS | 100 | Escrowed per fighter at lock |
| FIGHT_WINNER_PAYOUT / LOSER / DRAW | 150 / 50 / 100 | Returned after the fight |
| TURF_STAKE_COINS | 20 | District stake per fighter |
| TURF_HOUSE_CUT_PCT | 0 | House cut of the turf pot |
| COINS_PER_USDT | 100 | Deposit/withdrawal conversion |
| WITHDRAWAL_FEE_USDT | 1 | Withdrawal fee |
| COIN_VALUE_TOMAN | 1000 | Display value of one coin |
| DISTRICT_MOVE_COOLDOWN_HOURS | 168 | One district move per week |
| MAX_ACTIVE_PLAYERS | 0 | 0 = no player cap |

**Turf war settlement (turf v2):** districts are ranked by score = (wins + draws/2 + 10) ÷ (fights + 20), so a few lucky fighters cannot beat a big solid team; fights inside one district do not count (their stake is refunded). Each district's **front line** (its 5 best-rated staked fighters, picked at pairing) is paired with other front lines first, and every front-line result counts **twice** in the score. The winning district's fighters share the pot (every district's 20-coin stakes, minus the house cut) **by weight**: win 1.0, draw 0.6, loss 0.3, front line ×2. The rounding rest goes to the house. The other districts' fighters lose their stake. Ties at the top share the pot. If everyone ties, or only one district fought, everyone is refunded.

**Turf fairness rules:** a family that moved district in the last 48 hours fights that night without a team (no turf stake). No district may take a new family while it holds 40% or more of the fighters of the latest turf night, once that night had at least 20 fighters (`POST /hideout/district` → 409 `DISTRICT_FULL`).

**Revenge (حساب‌کشی):** the loser of a settled night fight may ask the winner for a rematch (`POST /rivalries {fightId}`, once per pair in 14 days). If the winner accepts (`POST /rivalries/{id}/accept`), the two are paired first on the next night they both lock, even though they met recently and even across a rating gap; level, practice and linked-account rules still apply. Normal stakes. Notifications `rivalry_request` and `rivalry_accepted`, both → `/war`.

**Live war page:** `GET /turf/live` returns the latest turf night's running tally per district (fighters, front line, fought, wins/draws/losses, `weightMilli`), whether it is settled, and the **weekly holder** (district with most turf wins in the last 7 nights). Cached 5 s; `/war` polls it every 5 s while visible.

**Account states** (`admissionStatus`): `WAITLISTED` → `INVITED` → `ACTIVE`, or `SUSPENDED`.
Activation: `POST /activation` with a deposit tx hash. In fake-money mode any `0x` + 64 hex works.

---

## 5. The penguin and the night fight

- **Engine v2.0.0** (`apps/api/internal/fight`). Coins never buy fight power. Every fighter spends
  the same **40-point budget** on power, guard, speed and tactics (each 4–18). HP = 180 + 7 × guard.
  - **power** = damage; **guard** = HP and armor; **speed** = initiative and dodging;
    **tactics** = accuracy, crits (a crit goes through 75% of guard) and GUARD parry chance.
- **Fight plan:** three cards, one per phase (exchanges 1–4, 5–8, 9+). RUSH beats FEINT, FEINT beats
  GUARD, GUARD beats RUSH. The winning card gets the upper hand for that phase (+25% damage,
  +10% accuracy). RUSH hits harder but is easier to hit; GUARD takes less and can parry; FEINT
  ignores half of guard.
- **Finisher:** one double-damage strike per fight, fired by a chosen trigger
  (OPPONENT_HP_BELOW_30, SELF_HP_BELOW_40, EXCHANGE_6). A GUARD card can parry it (50%).
- **Perks:** 9 small traits (ICE_BLADE, DEEP_CUT, WALL, SECOND_WIND, FIRST_STRIKE, THICK_SKIN,
  HUNTER, COOL_HEAD, RAGE), each worth about +1–5% win rate. Slots by level: 1 (level 1–2),
  2 (level 3–5), 3 (level 6+).
- **Length:** at most 15 exchanges; from exchange 12 damage grows 10% per exchange (fatigue); if
  nobody is down after 15, the judges decide by HP share.
- **Fair seeds (commit-reveal):** at lock time the server creates a secret for the night and stores
  its hash. Seed = hash(secret, fight id, both user ids). The secret is revealed after the night
  ran, and each fight stores its exact inputs (`fights.inputs`), so anyone can re-run it.
- **Items are cosmetic** for fights. Prep points no longer change a fight.
- **Balance:** `go run ./cmd/fight-balance -n 400` (in `apps/api`) prints archetype matchups,
  the card-edge curve, perk values and finisher triggers. Targets: matchups 40–60%, each won phase
  about +10%, perks +1–5%, draws under 1%, 9–13 exchanges. `TestBalance` guards the range.
- **Saved builds** live in `fight_builds`; a player without one fights with the default
  (10/10/10/10, plan GUARD, FEINT, RUSH, finisher OPPONENT_HP_BELOW_30). `GET /battle/build`
  returns the build and the rules; `PUT /battle/build` (Idempotency-Key) saves it, is validated on
  the server and is refused after tonight's lock (409). Screen: `/battle/plan`.
- **Opponent:** `GET /battle/opponent` returns WAITING (with `pairsAt`) or READY with the
  opponent's stat split, max HP, perks, finisher trigger, the card plans of their last 5 fights
  (never tonight's plan) and the player's district matchups (`team`). Notification kind
  `opponent_ready` is sent at pairing.
- **Analysis:** `GET /battle/fights/{id}/analysis` re-runs the fight 200 times with the plan played
  and with every one-card change (6 alternatives) and returns win rates, best first; `best` is set
  when a change gains more than 2 points. Cached after the first request. Older-engine fights
  answer 409.
- **Hidden rating:** Glicko-2 (`ratings.mmr` = rounded rating, plus `rd`, `vol`, `last_night`),
  start 1000, RD 350 down to 50, tau 0.5; RD widens for nights without a fight. Matchmaking never
  pairs ratings more than 300 apart, or levels more than 3 apart.
- **Leagues and seasons:** a season is 28 nights (season 1 starts 2026-12-07). Visible league points:
  a night win +20..+30, a loss −15..−25, by how strong the opponent was. Leagues every 300 points:
  STREET, ALLEY, DISTRICT, CITY (3 divisions of 100 each, 3 lowest); the top 100 of CITY are
  GODFATHER. A new season starts from half of last season's points. `GET /season`. Screen `/season`.
  Practice nights don't move league points.
- **Season-end rewards** (fish, XP and a cosmetic badge, **never coins**): after the first night run
  of a new season the server closes every finished season once (`season_closings`) and writes a
  reward for each fighter with at least 5 night fights that season. Base per league (division 3):
  STREET 100 fish/20 XP, ALLEY 250/40, DISTRICT 500/70, CITY 1000/120, GODFATHER 2500/250. Division 2
  gets ×1.25, division 1 ×1.5; the city's top 10 (GODFATHER rank 1-10) get ×2 and the TOP10 badge.
  Notification `season_reward` → `/season`. `GET /season` adds `ifEndedNow` (preview, null until 5
  fights), `fightsToQualify`, `rewardTable` and `rewards[]` (past seasons = badges, `claimedAt` null
  = claimable). `POST /season/rewards/{season}/claim` pays it (409 `ALREADY_CLAIMED` the second time).
- **Fight missions** (fish and XP only): the server counts progress from fight data; the client never
  reports it. Daily (reset at game midnight): `street_3` 40/8, `sandbox_1` 20/4, `street_win_2` 40/8.
  Weekly (Monday to Sunday): `night_3` 150/30, `night_win_2` 200/40, `street_15` 150/30, `turf_win`
  200/40, `front_line` 150/30, `revenge_win` 150/30, and the **weekly chest** (`weekly_chest`, 400/80)
  after claiming any 4 weekly missions. `GET /missions` → `{daily[], weekly[], chest}` with
  `progress`, `target`, `ready`, `claimed`, `resetsAt`; `POST /missions/{key}/claim` (409
  `MISSION_NOT_READY` / `ALREADY_CLAIMED`, 404 unknown key). Text and "go" links per key live in
  `fa.ts` (`missionText`, `missionHref`). Screen `/missions`; summary card on Home; link on `/battle`.
- **Card unlock ladder (new fighters):** a brand-new fighter has RUSH and GUARD and the starting
  finisher (`OPPONENT_HP_BELOW_30`). FEINT opens after 2 street fights; every finisher after 5 street
  fights or 1 night fight; everything is open from level 3. Their first nights are practice nights
  against other new fighters, so a half-open plan never fights for coins. `GET /battle/build` adds
  `unlocks[] {key FEINT|FINISHERS, unlocked, progress, target}`; `PUT /battle/build` with a locked
  card or finisher → 400 `CARD_LOCKED`; the street fight response has `unlocked[]` (show a toast).
  Night and street fights swap anything locked (FEINT→RUSH, finisher→starting one).
- **Fight achievements:** `street_regular` (50 street fights), `veteran` (50 night fights),
  `front_liner` (5 front-line nights), `revenge_served` (win a revenge), `city_league` (reach CITY in
  a season), `decorated` (collect a season reward), `mission_10` (collect 10 mission rewards).
- **Street fights** (`GET /street`, `POST /street/fight` with Idempotency-Key): 5 tickets a game day,
  against the saved build ("ghost") of a random real fighter within 3 levels. Win 15 fish + 8 XP,
  draw 10 + 5, loss 5 + 3. Never coins, never the night rating. Screen `/street`.
- **Sandbox** (`POST /battle/sandbox {build, dummy}`): 100 fights of a (possibly unsaved) build
  against a public dummy (heavy, fast, clever, balanced), 30 runs a day. Never tonight's opponent.
- **Practice nights:** a fighter's first `PRACTICE_NIGHTS` (default 3) nights have no stake and no
  turf stake; they only meet other practice fighters and earn fish (30/20/10) and XP. Notification
  payload has `practice: true` and `fish`.
- **Result:** `GET /battle/fights/{id}` gives the summary, replay events, explanation, tip, `night`
  and `opponent` (`{username, level, district}`, or null when the other side was not a player).
- **Verify:** `GET /battle/fights/{id}/verify` returns seed, inputs, secret hash, both players' ids
  (`playerA` = PLAYER side, `playerB` = OPPONENT side, part of the seed formula), `mySide`, and
  (after the night) the secret and `seedMatches`. The page `/battle/verify/{id}` (linked under every
  fight result as «این نتیجه رو خودت چک کن») loads the **same Go engine compiled to WebAssembly**
  (`/verify/fight.wasm` + `/verify/wasm_exec.js`, built by `make wasm` and by `deploy/Dockerfile.web`,
  never committed) and checks four things in the player's own browser: rules version, the replay
  gives the same events and result, the revealed secret matches the hash published before the
  night, and the seed comes from that secret. `TestGoldenOutcomes` pins the engine output; `make
  test-wasm` runs it under WebAssembly to prove both builds give the same fights. If you change the
  mechanics, bump `ConfigVersion` and the golden hash together.
- **Linked accounts (clusters):** before each night's pairing the server groups accounts that look
  like one person: referral chain, a shared wallet (linked wallet, deposit sender or withdrawal
  address), or a shared sign-in IP. An IP or wallet shared by more than 3 accounts links nobody
  (mobile carriers, cafés and exchange hot wallets). Only a keyed hash of the IP is stored. Accounts
  in one cluster are never paired and cannot ask each other for revenge. Players never see clusters.
- **Tank-watch:** after each night the server raises review flags (never automatic punishment):
  `REPEAT_LOSS_TO_SAME` (lost to the same fighter 2+ times in 14 nights), `LOSS_STREAK` (6+ staked
  losses in a row), `SHARED_IP_FIGHT` (fought someone who signs in from the same IP). Admins see
  them at `GET /admin/v1/risk/flags?open=1` and close them with
  `POST /admin/v1/risk/flags/{id}/resolve {resolution: CLEARED|ACTIONED, reason}` (audited). The admin console shows them on the Risk page
  (`admin/src/app/(console)/risk/tank-watch.tsx`): open/all filter, counts per kind, Clear/Actioned
  buttons that ask for a reason (needs `risk.act` and step-up).
- **Night run at scale:** fights settle in parallel (`NIGHT_WORKERS`, default 8, capped at half the
  database pool; raise the pool with `pool_max_conns` in `DATABASE_URL`). Each fight touches only its
  two fighters and the ledger is append-only, so fights never block each other. `TestNightLoad`
  (`PENGU_LOAD_PLAYERS`, `PENGU_LOAD_WORKERS`) runs a full night and checks the ledger still sums
  to zero; one fight simulates in about 18 µs.
- **Turf score** is shrunk toward 50%: (wins + draws/2 + 10) / (fights + 20), front-line fights count
  twice. A fight against your own district does not count; its turf stake is refunded. See §4.
- **Pairing order at 22:00:** accepted revenge rematches, then front line vs front line, then everyone
  else (front-liners left over included).
- **The client only replays `FightDetail.events`.** Never simulate. Each event has `seq`, `type`,
  `actor` (PLAYER/OPPONENT/SYSTEM) and `data` (amount, crit, HP, energy). `explanation[]` and
  `recommendation` are server text to display.
- **Night market:** `GET /market/catalog` returns 6 items that rotate daily, the same for everyone,
  and refresh at midnight. `POST /market/purchase` pays with cash or voucher coins. The item shown is
  the item received.
- **Loadout:** `PUT /penguin/loadout` (Idempotency-Key header) is rejected after the lock (409).
- **Daily tasks** (`/tasks`): open_intel, review_replay, configure_loadout, training (3×) and
  visit_market. They reward XP, voucher coins and prep points (prep points no longer affect fights in v2).
- **Battle phases** (`/battle/today`): PREP → PLANNING (22:00–23:55, opponent known) → LOCKED →
  FIGHTING → SETTLED. **Readiness** (`/home`):
  READY, NEEDS_COINS, NEEDS_LOADOUT or LOCKED.

---

## 6. The hideout

### 6.1 Goods and accrual
- Production is lazy: `amount = stored + perHour × elapsed`, capped per good by `capacity`.
  Know-how is uncapped. The server returns `amount` at `serverTime` and `perHour`, and the client may
  animate `amount + perHour × (now − fetchedAt)` for display, clamped to `capacity` (except
  know-how). Re-fetch after every action.
- The base income is 30 fish per hour with no buildings.
- Rewards, trades, loot and transfers can push a good above `capacity`. Production of that good then
  pauses until it drops below. Show the amount as is and do not clamp a stored value.

### 6.2 Lots and the build queue
- There are 22 lots. Slot 0 is Headquarters (HQ). Slots 1–21 hold any other building, one of each
  type. The home screen shows slots 0–11 as the «حیاط جلو» (front yard) tab and 12–21 as the
  «حیاط پشتی» (back yard) tab.
- **One construction at a time per hideout** (409 `BUILD_QUEUE_BUSY`).
- No building can be above the HQ level (`needsHeadquarters`). The maximum level is 30. The longest
  build is 24 hours.
- A finished build completes on the next request, or within about 2 seconds via the worker. Show a
  countdown from `queue.finishesAt` and re-fetch when it hits zero.
- A new building (level 1) also needs its `requires` (other building levels) and its `tech`
  (research). Use the server's `options[]`: `next` (the cost and time of the next level, with
  discounts already applied), `missing`, `needsTech`, `needsHeadquarters` and `gain` (what the next
  level adds, from the same formulas the hideout runs on: per-hour production by resource such as
  `{"fish": 40}`, `storage`, `crewCap`, `morale`; empty for effects that are not a number, like cost
  or time cuts, which only `effect` describes). **Do not recompute costs or gains.**
- Upgrade: `POST /hideout/buildings/{slot}/upgrade` with `{ "building": "<key>" }` for an empty slot,
  or an empty body to upgrade what is there.

### 6.3 Building catalog (v hideout-v1.4.0)
Cost of level L = round(fishBase × growth^(L−1)) fish. From `racketFrom` on, it also costs
round(racketBase × growth^(L−racketFrom)) of the **active hideout's district good**. Time =
timeBase × timeGrowth^(L−1). The exact table for all 30 levels is at `GET /hideout/catalog`.

| key | Name | L1 fish | Effect per level | Needs to found |
|---|---|---|---|---|
| headquarters | Headquarters | 250 (+district good from L3) | Caps every other building's level; crew housing +10; morale +2 | always there |
| fish_market | Fish market | 120 | +40 fish/h | — |
| racket | Racket | 200 | +25 district good/h | — |
| stash_house | Stash house | 160 | +3,000 storage per good; +300 raid-protected per good | — |
| counting_room | Counting room | 100 | +10 know-how/h | — |
| speakeasy | Speakeasy | 300 | +3% fish (max +90%); morale +4 | Prohibition, HQ 2, Fish market 3 |
| union_hall | Union hall | 350 (+good from L2) | +3% district good (max +90%) | Labor organizing, HQ 3, Racket 3 |
| fixer_office | Fixer's office | 400 | −1% fish build cost (max −50%) | Bribery, HQ 3 |
| smuggler_dock | Smuggler's dock | 450 (+good from L1) | −1% district-good build cost (max −50%) | Night boats, HQ 4, Racket 2 |
| night_crew | Night crew | 600 (+good from L1) | −2% build time (max −40%) | Off the books, HQ 5, Fixer's office 2 |
| cold_storage | Cold storage | 700 (+good from L1) | +5,000 storage per good | Refrigeration, HQ 6, Stash house 5 |
| gym | Gym | 350 | +1% attack and defence (max +30%) | Street training, HQ 3 |
| garage | Garage | 400 (+good from L2) | +5 driver places | Getaway cars, HQ 3 |
| armory | Armory | 500 (+good from L1) | +5 shooter places | Gunsmith, HQ 4, Gym 2 |
| bunker | Bunker | 500 (+good from L1) | +5 bodyguard places; +5% defence (max +50%) | Fortify, HQ 4 |
| law_office | Law office | 700 (+good from L1) | +2 lawyer places | Legal team, HQ 5, Fixer's office 2 |
| watchtower | Watchtower | 250 | +2 spy power (counts as 2 lookouts) | Watch posts, HQ 2 |
| pawn_shop | Pawn shop | 300 | +5% raid loot (max +50%) | Fence, HQ 3 |
| print_shop | Print shop | 450 | +15 know-how/h | Printing press, HQ 4, Counting room 4 |
| radio_room | Radio room | 600 (+good from L1) | +1 spy power; +2% damage to the district boss (max +40%) | Wiretap, HQ 5, Watchtower 3 |
| clinic | Clinic | 550 (+good from L2) | Brings back 5% of crew lost in fights (max 50%) | Street doctor, HQ 4 |

Build time is cut by research `timeCutPct` (customs contacts, max −30% from research) on top of
the night crew.

Storage cap per good = (2,000 + 3,000 × stash + 5,000 × cold) × (100 + research storage %) / 100.

### 6.4 Research (know-how)
Research is instant. You pay know-how and the effect applies from that moment. There are 30 techs
in 4 branches (`POST /hideout/research/{tech}`):

| Branch | key | Name | Cost | Requires | Effect |
|---|---|---|---|---|---|
| streets | protection_money | Protection money | 40 | — | +5% fish |
| streets | prohibition | Prohibition | 90 | protection_money | Unlocks speakeasy |
| streets | labor_organizing | Labor organizing | 150 | protection_money | Unlocks union hall |
| streets | cooked_books | Cooked books | 400 | prohibition, labor_organizing | +10% fish and district good |
| brains | ledgers | Ledgers | 30 | — | +10% know-how |
| brains | bribery | Bribery | 120 | ledgers | Unlocks fixer's office |
| brains | off_the_books | Off the books | 350 | bribery | Unlocks night crew |
| brains | franchise | Franchise | 500 | bribery | Allows a second hideout |
| brains | think_tank | Think tank | 700 | off_the_books, cooked_books | +20% know-how |
| docks | loose_floorboards | Loose floorboards | 50 | — | +10% storage |
| docks | night_boats | Night boats | 150 | loose_floorboards | Unlocks smuggler's dock |
| docks | refrigeration | Refrigeration | 300 | night_boats | Unlocks cold storage |
| docks | bulk_deals | Bulk deals | 500 | refrigeration | −5% build cost |
| streets | fence | Fence | 250 | protection_money | Unlocks pawn shop |
| streets | black_market | Black market | 1200 | cooked_books, fence | +15% fish and district good |
| brains | printing_press | Printing press | 450 | ledgers | Unlocks print shop |
| brains | empire | Empire | 1500 | franchise | Allows a third hideout |
| brains | mastermind_plan | Mastermind plan | 2000 | think_tank | +25% know-how |
| brains | dynasty | Dynasty | 3000 | empire | Allows a fourth hideout |
| docks | watch_posts | Watch posts | 120 | loose_floorboards | Unlocks watchtower |
| docks | deep_vaults | Deep vaults | 800 | bulk_deals | +20% storage; +500 raid-protected per good |
| docks | customs_contacts | Customs contacts | 1200 | deep_vaults | −10% build time |
| muscle | street_training | Street training | 60 | — | +10% attack; unlocks gym |
| muscle | getaway_cars | Getaway cars | 150 | street_training | Unlocks garage (drivers) |
| muscle | fortify | Fortify | 200 | street_training | +10% defence; unlocks bunker (bodyguards) |
| muscle | gunsmith | Gunsmith | 250 | street_training | Unlocks armory (shooters) |
| muscle | wiretap | Wiretap | 300 | watch_posts | Unlocks radio room |
| muscle | street_doctor | Street doctor | 350 | fortify | Unlocks clinic |
| muscle | legal_team | Legal team | 400 | gunsmith, bribery | Unlocks law office (lawyers) |
| muscle | iron_discipline | Iron discipline | 900 | legal_team, street_doctor | +15% attack and +15% defence |

Research is stored **per hideout**. A second hideout starts with none.

### 6.5 Crew and morale (Ikariam's population/satisfaction, re-themed)
- **Housing (cap)** = 10 + 10 × HQ level.
- **Hire:** 25 fish each, 1–500 per call, up to the cap (409 `CREW_HOUSING_FULL`).
- **Dismiss:** idle crew only, with no refund.
- **Jobs** (`PUT /hideout/crew` with all nine counts at once; the sum must be ≤ total). Shooters,
  bodyguards, drivers and lawyers are capped by their building (`crew.unitCaps`); going over gives
  409 `REQUIREMENT_NOT_MET`:

| job | Output per penguin per hour at 100% morale |
|---|---|
| fishers | +3 fish |
| runners | +2 of the hideout's district good |
| accountants | +1 know-how |
| muscle | none. Fighter: attack 10, defence 12, carries 25 |
| lookouts | none. Scouting and catching spies |
| shooters | none. Fighter: attack 22, defence 6, carries 10. 5 places per armory level |
| bodyguards | none. Fighter: attack 2, defence 25, carries 5. 5 places per bunker level |
| drivers | none. Fighter: attack 3, defence 2, carries 80. 5 places per garage level |
| lawyers | none. Each cuts fight losses by 3% (max 60%) and raid heat. 2 places per law office level |

Counters, in plain words for players: shooters hit hard but fall to bodyguards; bodyguards hold the
door but carry almost nothing; drivers bring the loot home but cannot fight; muscle is the
all-rounder. `crew.units`, `crew.attackPower`, `crew.defensePower` and `crew.carry` come from the
server; show them, do not recompute.

- Crew output is added to the building base before the percent bonuses, so speakeasy and union hall
  boost it too.
- **Morale %** = 80 + 4 × speakeasy + 2 × HQ + 2 × district works level − floor(crew total / 4),
  clamped to 20–150. Show it with a short hint about what raises and lowers it.
- Every crew change settles goods first, so production numbers in the response are already new.
- `crew.baseYield` in `GET /hideout` carries the per-worker numbers of the table above; show those,
  never hard-code them.

### 6.6 District works (Ikariam's island donation, re-themed)
- Every family in a district pays fish into one pool (`POST /district/works/donate`, 10 to
  1,000,000 fish).
- Level n costs 2,000 × 1.5^(n−1) fish, up to level 20.
- Each level gives **+5% district good** to every hideout in that district and +2 morale.
- `GET /district/works` shows the level, progress, next cost, my total and the top 10 donors. It
  uses the **active** hideout's district.

### 6.7 Goods market (trading post)
- Only racket goods can be sold, not fish. Price 1–1,000 fish per unit, quantity 1–100,000, at most
  5 open offers.
- Goods leave the seller's hideout at listing (escrow) and come back if the offer is cancelled.
- Buyers may buy part of an offer. The buyer pays price × qty; the seller gets that **minus 2%,
  which is burnt**.
- `GET /trade?good=ice` returns the 30 cheapest open offers and my offers. Buying your own offer
  gives 403. A sold-out or cancelled offer gives 409 `OFFER_GONE`.

### 6.8 Raids and scouting (Ikariam's pillage and spies, re-themed)
**Goods only. Coins never move.**

- **Who can be raided:** a hideout in **another district**, owned by another player, where both
  sides have **HQ ≥ 3** (new families are safe) and the target's HQ is no more than 3 below the
  attacker's.
- **Scout** (`POST /raids/{hideoutId}/scout`) costs 20 fish and needs ≥ 1 lookout. Success chance =
  (myLookouts + 1) ÷ (myLookouts + 1 + theirLookouts). On success you get a report: goods, protected
  amount, muscle, lookouts, defence and shield. On failure you lose 1 lookout and the target gets a
  `scout_caught` alert.
- **Raid** (`POST /raids/{hideoutId}/attack`) needs ≥ 1 muscle.
  - Attack = Σ(unit count × unit attack) × (100 + attack %) / 100, where attack % = research +
    gym level (max 30). Defence = (10 × HQ + Σ(unit count × unit defence)) × (100 + defence %) / 100,
    where defence % = research + gym + 5 × bunker (max 50). Win chance = attack ÷ (attack + defence).
  - Win: carry = Σ(unit count × unit carry) × (100 + 5 × pawn shop, max 50) / 100 goods. Loot is
    taken from what is above the target's **protected** amount (300 + 300 × stash house level +
    research, per good), split in proportion. The attacker loses 10% of each fighting unit and the
    defender loses 20%.
  - Loss: the attacker loses 30% and the defender loses 10%.
  - Lawyers shrink the loss percent first (3% each, max 60%), then the clinic brings back 5% per level
    (max 50%) of those lost. Losses are rounded down. Lawyers never die.
  - Spy power P = lookouts + 2 × watchtower + radio room (both sides).
- **Spy missions** (`POST /raids/{hideoutId}/scout {mission}`; `missions[]` and `radioRoom` come in
  `GET /raids`):

| mission | Cost | Lookouts needed | Odds | Report | Caught |
|---|---|---|---|---|---|
| scout | 20 fish | 1 | (P+1) ÷ (P+1+T) | goods, protected, units, defence, shield | lose 1 lookout |
| deep | 50 fish | 3 | P counts 80% | + every building level and the research list | lose 1 lookout |
| sabotage | 80 fish | 5 + radio room | P counts 60% | target's defence −15% for 1 hour | lose 2 lookouts |

  The target gets `scout_caught` when a team is caught, and `sabotaged` at once when a sabotage
  works, so nobody is hit by surprise. Raids read the cut from `hideouts.sabotaged_until`.
  - Cooldown: one raid per hideout every **30 minutes** (409 `RAID_COOLDOWN` with `until`). The
    target gets a **3-hour shield** (409 `TARGET_SHIELDED`).
  - The defender gets a `raided` alert.
- **Board** (`GET /raids`) returns own attack, defence, protected amount, nextRaidAt, shieldUntil,
  canRaid, up to 20 targets nearest in HQ level, the last 20 raids from both sides (`won` is from
  *this* player's side) and the last 10 scouting reports.
- The UI must never show a guaranteed outcome. Showing "chance ≈ attack/(attack+defence)" from a
  scout report is fine; label it an estimate.

### 6.9 More hideouts (Ikariam's palace/colonies, re-themed)
- At most **2 hideouts**, one per district; the *empire* research on the home hideout allows a third
  and *dynasty* a fourth. The price below is multiplied by the number of hideouts you already own.
- Requirements are checked on the **home** hideout: HQ ≥ 6 and the *franchise* research. The price
  is paid from the **active** hideout: 4,000 fish + 1,000 of its district good.
- The new hideout starts with HQ 1 and 500 fish and becomes active.
- `POST /hideouts/{id}/select` switches the active hideout. `GET /hideouts` lists them, active first,
  with `isHome`.
- `POST /hideouts/transfer` ships goods from the active hideout to another of your own. **5% of each
  good, rounded up, is lost on the way.**
- **The turf team, district chat and district moves always use the home hideout.** Works, raids,
  trade and crew use the active one.

### 6.10 Godfather favours (Ikariam's temple/miracles, re-themed)
- After each turf war, the district that won "holds the city". Each player who **fought for that
  district and won** may claim **one** favour for that night, until the next war settles:
  - **Tribute:** 300 + 100 × district works level fish into the active hideout.
  - **Protection:** every hideout of the family is shielded from raids for 12 hours.
  - **Recruits:** +10 crew in the active hideout, up to housing (409 `CREW_HOUSING_FULL` if full).
- `GET /godfather` returns night, districtName, `eligible`, `claimed` and `favors[]`.
  `POST /godfather/claim {favor}` returns 403 `NOT_GODFATHER` or 409 `ALREADY_CLAIMED`.

### 6.11 District move
`POST /hideout/district {districtId}` moves the **home** hideout, once a week. It cannot move into
the district of your other hideout (400 `INVALID_REQUEST`), nor into a district holding 40% of the
city's fighters (409 `DISTRICT_FULL`, see §4). Tonight's team is already frozen at lock, and a family
that moved in the last 48 hours fights without a team, so a move counts from the second night on.

### 6.12 Street gangs («باندهای خیابونی», PvE)
- A ladder of 30 computer gangs per player (`GET /gangs`, `POST /gangs/attack`). Nobody real loses
  anything.
- Gang L defence = round(30 × 1.32^(L−1)) + 10 × L. Win chance = attack ÷ (attack + defence), from the
  same attack power as raids. Loot = fish 80 + 60 × L × 1.08^(L−1), plus 10 × L district good and
  4 × L of a rare good, times the pawn shop bonus. XP 4 + L on a win.
- Losses: 8% on a win, 25% on a loss (lawyers and clinic apply). After every attack the crew rests
  40 minutes (409 `CREW_RESTING`). After gang 30: 409 `ALL_GANGS_BEATEN`. No fighters: 409
  `CREW_REQUIRED`.
- Screen `/play/gangs` (More → «باندهای خیابونی»). The win chance is shown as an estimate.

### 6.13 District boss («غول محله», weekly co-op PvE)
- Every ISO week each district gets one boss (walrus king, seal twins, orca don or polar bear).
  HP = 4,000 + 1,500 × clamp(families in the district, 5, 300). Players of the district get a
  `boss_spawned` alert.
- `POST /boss/hit`: 3 hits per game day, 30 fish each (409 `NO_HITS_LEFT`). Damage =
  max(attack × (100 + radio room bonus) / 100, 50 + 10 × player level) × random 0.8–1.2. The crew
  does not die. After the kill: 409 `BOSS_DEFEATED`.
- On the kill the pot (half of max HP, in fish) is split by damage share, +100 fish to every hitter
  and +50 XP to the top 3; everyone gets a `boss_defeated` alert. Fish only, never coins.
- `GET /boss` returns the boss, the damage board, the pot and my hits left. Screen `/play/boss`.

---

## 7. Progression

- **XP and level:** level = 1 + floor(sqrt(XP / 40)). XP for level n = 40 × (n−1)². Ranks are in
  section 1.
- **Streak:** `POST /streak/claim` once per game day; missing a day resets it. Rewards are fish and
  XP, never coins. `streak.week` in `GET /progress` is the server's schedule for the current 7-day
  block (days 1-7, 8-14, ...) and `streak.broken` says a day was missed; show those, never compute
  rewards in the client.
- **Achievements** (`GET /progress`) are unlocked automatically by the server and pay XP and fish:

| key | Title | Condition | XP | Fish |
|---|---|---|---|---|
| first_words | First Words | Send a message | 10 | 50 |
| first_brick | Laying Bricks | Start a construction | 10 | 100 |
| headquarters_5 | Solid Front | HQ level 5 | 60 | 500 |
| made_man | Made Penguin | Level 3 | 30 | 300 |
| capo | Capo | Level 6 | 80 | 800 |
| first_blood | First Blood | 1 night win | 20 | 200 |
| enforcer | Enforcer | 10 night wins | 100 | 1000 |
| turf_king | Turf King | 1 turf war won | 50 | 500 |
| turf_dynasty | Dynasty | 5 turf wars won | 150 | 1500 |
| loyal_7 | Loyal | 7-day streak | 50 | 500 |
| new_turf | New Turf | Move district | 10 | 100 |
| bright_idea | Bright Idea | 1 research | 15 | 150 |
| mastermind | Mastermind | 8 researches | 120 | 1200 |
| patron | Patron | Donate 1,000 fish | 40 | 300 |
| first_deal | First Deal | A market trade | 15 | 100 |
| full_house | Full House | Crew of 20 in one hideout | 25 | 200 |
| first_heist | First Heist | Win a raid | 30 | 200 |
| eyes_everywhere | Eyes Everywhere | A successful scout | 15 | 100 |
| street_regular | Street Regular | 50 street fights | 40 | 300 |
| veteran | Veteran | 50 night fights | 120 | 1000 |
| front_liner | Front Liner | 5 front-line nights | 60 | 500 |
| revenge_served | Revenge Served | Win a revenge rematch | 30 | 250 |
| city_league | Big Shot | Reach CITY in a season | 100 | 800 |
| decorated | Decorated | Collect a season reward | 30 | 200 |
| mission_10 | Busy Bee | Collect 10 mission rewards | 40 | 300 |

- **Mentor** (`GET /mentor`, `POST /mentor/claim`): Nonno Frost's 10 missions are claimed **in
  order**. Each is checked on the server from real state (409 `NOT_READY` otherwise). `current.href`
  is the route where the mission is done.

| # | key | Goal | Fish | XP |
|---|---|---|---|---|
| 1 | fish_market | Build a fish market | 100 | 10 |
| 2 | headquarters_2 | HQ level 2 | 150 | 10 |
| 3 | counting_room | Build a counting room | 150 | 15 |
| 4 | research | First research | 200 | 15 |
| 5 | streak | Claim the daily reward | 100 | 10 |
| 6 | hire | Crew of 5 | 150 | 15 |
| 7 | assign | 5 crew with jobs | 150 | 15 |
| 8 | donate | 100 fish to district works | 200 | 20 |
| 9 | trade | Buy or sell on the market | 250 | 25 |
| 10 | district_chat | Write in the district chat | 500 | 50 |

  The card hides when `finished` is true.

---

### Tutorial fight (first ten minutes)

- A brand-new player signing up on `/welcome` lands on `/play/tutorial`: عمو یخی explains the three
  phases and the card triangle, **tells his plan** (GUARD, GUARD, RUSH) and the player picks a card
  per phase. `POST /tutorial/fight {plan}` shows a win when the plan beats at least two of his
  phases, else a loss with a hint, and the player tries again. Nothing is at stake; the first win
  pays 100 fish and 10 XP once (`player_tutorial`). Until it is done, `GET /todo` lists `tutorial`
  first and urgent.
- All three cards are open in the tutorial (it is practice), even though FEINT is still locked for
  real fights until 2 street fights.

### "What now?" list

- `GET /todo` returns at most 8 suggestions `{key, href, count?, urgent}`, ordered by the server
  from real state: tonight's plan when the opponent is known, the daily reward, a ready mentor step,
  ready missions, a season reward, a godfather favour, revenge requests, an idle build queue with
  something affordable, an affordable research, idle crew, street tickets left (and later family
  help, bounties and the tutorial).
- The client shows the first three (`TodoCard`, on the `/play` safehouse) with `todoText[key](count)`
  from `fa.ts`, a red dot when `urgent`, and links through `toPlay(href)`. Never compute these in
  the client. A new key needs a `todoText` entry, or the client hides it.

### Player analytics (admin only)

- Every signed-in request marks the player active for that game day (`player_days`, one insert per
  player per day, written in the background). Player actions that call `onGameEvent` also record the
  first time a player reached that step (`funnel_steps`: build_started, street_fought, researched,
  traded, tutorial_done, family_joined and so on).
- `GET /admin/v1/analytics/retention` (analytics.view) returns active players today/7/30 days,
  D1/D7/D30 return rates of the last 60 days of sign-ups, daily cohorts and the funnel. The admin
  Analytics page shows them. Players never see any of it.
- When you add a new player action, call `s.onGameEvent(ctx, userID, "<event>")` so it shows in the
  funnel; add the step to `FunnelOrder` (httpapi/analytics.go) if it should appear in order.

### Game admin panel, bans and mutes (admin only)

- The admin console (`admin/`, Next.js, Persian, right to left) is the game's control room. Each
  admin has one role: SUPER_ADMIN, GAME_MASTER, OPS_ADMIN, FINANCE_ADMIN, RISK_ADMIN,
  CONTENT_ADMIN, SUPPORT, MODERATOR or READ_ONLY. The server checks the permission on every
  request (`admin.RolePermissions()`); `admin/src/lib/permissions.ts` only mirrors it for the UI.
- Game tools (`/admin/v1/game/*`, `/admin/v1/users/{id}/game|goods|rename|...`,
  `/admin/v1/sanctions`, `/admin/v1/moderation/*`) are listed in `admin/CODEX-BACKEND-SPEC.md`
  (A15) and in the contract. Every change needs a reason, a passkey step-up and writes an audit
  row in the same transaction. Admins give or take **goods** only; coins move only through grants
  and the ledger.
- A **ban** (`player_sanctions`, kind BAN) signs the player out; every player request then returns
  403 `ACCOUNT_BANNED`, and the player is left out of the night fight. A **mute** (kind MUTE) makes
  DMs, district chat and family chat return 403 `MUTED`; the player can still play. Both can be
  timed or permanent and can be lifted early. The player sees the public note, never the
  internal reason. In the player app show the Persian text from `fa.ts` for both codes.
- New notification kinds the player app must show: `admin_gift` (an admin gave goods),
  `muted`, `renamed_by_admin`, `family_kicked_admin`.
- Each page of the admin console has a guided tour (`admin/src/lib/tours.ts`): it plays once the
  first time an admin opens the page and again from «راهنمای این صفحه». Every step says what the
  part does and, in the yellow «چه می‌شود؟» box, what happens in the game if you press it. When you
  add an admin page or a risky button, add its tour step (target it with `data-tour="..."`).

## 8. Social

- **DMs:** `GET /messages` (conversations), `GET /messages/{username}` (history, marks read),
  `POST /messages/{username}` (1–500 characters, rate-limited). If you blocked the player, or they
  blocked you, the response is 403.
- **District chat:** `GET /district-chat?after=<id>` to poll, `POST /district-chat`. The room is the
  **home** district's.
- **Blocks:** `PUT/DELETE /blocks/{username}`.
- **Notifications:** `GET /notifications` (newest 50), `POST /notifications/read`. The badge comes
  from `GET /unread`; poll about every 30 seconds. **There are no WebSockets, so poll.**

| kind | payload fields | Suggested text and link |
|---|---|---|
| message | from | "{from} sent you a message" → /messages/{from} |
| build_complete | building, level | "{Building} reached level {level}" → /hideout |
| fight_result | result, … | Night result → /battle |
| turf_result | outcome, … | Turf result → /city |
| opponent_ready | night | Tonight's opponent is known → /battle/plan |
| rivalry_request | rivalryId, from | "{from} wants revenge" → /war |
| rivalry_accepted | rivalryId, from | "{from} accepted, next night" → /war |
| achievement | key, title, xp, fish | "Achievement unlocked: …" → /profile |
| streak | day, fish, xp | → /profile |
| trade_sold | buyer, good, qty, fish | → /trade?good= |
| mentor | key, title, fish, xp | "Mission done: …" → /home |
| raided | from, hideout, lost (bool), loot, muscleLost | lost=true: "{from} raided {hideout}…"; false: "…your muscle threw them out" → /raids |
| scout_caught | from | "Your lookouts caught a spy from {from}" → /raids |
| family_request | from | "{from} wants to join your family" → /family |
| family_joined | who, family | "{who} joined {family}" → /family |
| family_kicked | — | "You were removed from your family" → /family |
| family_help | from, seconds | "{from} helped; your build ends {seconds} sooner" → /hideout |
| friend_followed | from | "{from} added you as a friend" → /player/{from} |
| bounty_placed | fish | "Someone put a bounty on you; {fish} fish on your head now" (placer stays anonymous) → /battle/plan |
| bounty_claimed | hunter, fish | "{hunter} beat you and took {fish} fish" → /bounties |
| bounty_paid | hunter, target | "{hunter} beat {target} and took your bounty" → /bounties?tab=mine |
| bounty_expired | target, fish | "Nobody got {target}; your {fish} fish came back" → /bounties?tab=mine |
| bounty_defended | hunter | "{hunter} came for the bounty on your head and lost" → /bounties |
| family_jailed | who | "Police caught {who}; you can pay their bail" → /jobs |
| bailed | from, fish | "{from} paid {fish} fish bail and got you out" → /jobs |
| heist_planned | from, kind | "{from} planned a heist; take a role" → /family?tab=heist |
| heist_done | kind, success, fish | won: "The heist worked; {fish} fish is your share"; lost: "The heist went wrong" → /family?tab=heist |

Every `kind` must have a case in the client's switch. When a new kind is added on the server, add
it here and in `NotificationKind`.

---

### Families («باند» on screen)

- A family here is a **player-made group** of up to 30 bosses in one district. On screen it is
  always «باند», because «خانواده» already means one player's own family. Code, API and tables say
  `family`.
- Found one from level 3 (`POST /families`), name 3-24 characters, tag 2-4 letters or digits,
  open (anyone joins) or closed (join requests that an officer accepts). Roles and what they may do
  (`perms` in `GET /family`): BOSS (everything), up to 2 UNDERBOSS (requests, kick members,
  settings, pacts), up to 3 RECRUITER («عضوگیر», requests), up to 2 DIPLOMAT («سفیر», pacts),
  MEMBER. Only the boss changes roles. A boss must hand over before leaving; a boss alone closes it.
- Members must have their **home** hideout in the family's district. `POST /hideout/district`
  answers 409 `LEAVE_FAMILY_FIRST` while the player is in a family.
- **Chat:** `GET/POST /family/chat` (poll every 10 s while visible).
- **Help:** a member asks help for their running build (`POST /family/help`); every other member can
  help once (`POST /family/help/{id}`): 3% of the full build time, at least 60 s, at most
  min(10, members−1) helps. The first 10 helps of a game day pay the helper 5 fish each. Help never
  touches coins. Open help requests show on the "what now?" list (`family_help`).
- **Week score** (Monday to Sunday, per member): night win 3, night draw 1, street win 1, raid won 2,
  help given 1. `GET /families/top` ranks the city's families by the sum.
- **Pacts** («پیمان»): `POST /families/{id}/pact` asks, `POST /family/pacts/{id}/accept` accepts,
  `DELETE /family/pacts/{id}` declines, takes back or ends. At most 3 per family (409
  `TOO_MANY_PACTS`, `PACT_EXISTS`). Members of pact families cannot raid or spy on each other (409
  `ALLIED_FAMILY`) and do not show as raid targets. Alerts `pact_request`, `pact_accepted`,
  `pact_ended` go to officers who may handle pacts.
- **Blocks** («بلوک‌های محله»): every district has 6 blocks. On the first read of a week, the three
  families of the district with the best week score **last week** take 3, 2 and 1 blocks; the rest
  stay empty. Every member of a holding family may collect 60 fish per block once a game day
  (`GET /family/blocks`, `POST /family/blocks/claim`; 409 `NO_BLOCKS` / `ALREADY_CLAIMED`). Shows on
  the "what now?" list (`blocks`). Fish only.
- Notifications: `family_request` (to officers), `family_joined` (to everyone in the family),
  `family_kicked`, `family_help` (`from`, `seconds`). All link to `/family`, help to `/hideout`.
- Screen: `/play/family` (More → «باند»): not in a family → why, district list with join/ask, create
  form or the level-3 note, the week's best; in a family → header with tag, rank and role, tabs
  members / chat / help / heist / turf (blocks and pacts) / requests (officers) / best (`?tab=`).

### Friends and blood rivals («رفیق‌ها و دشمن‌های خونی»)

- Friends are one-way follows (`PUT/DELETE /friends/{username}`), at most 200 (409 `TOO_MANY`).
  The followed player gets `friend_followed`. No money moves, ever.
- A **blood rival** is anyone you met at least twice in night fights in the last 60 days; the list
  shows the head-to-head (your wins, their wins, draws). It is computed, never stored.
- `GET /players/{username}` is the public card: level, district, family tag, league, today's
  activity, night record and head-to-head with you. Screen `/play/player/[username]`; family member
  names and leaderboard rows link to it.
- Screen: `/play/friends` (More → «رفیق‌ها و دشمن‌ها»), tabs friends / blood rivals.

### Bounties («جایزه روی سر»)

- Put 50-1000 **fish** (never coins) on the head of someone who fought you at night in the last 30
  days or raided you in the last 14 (`POST /bounties`). The fish leave your stock at once; 3 a day,
  one open bounty per target. Linked accounts cannot. The target is told, but not by whom.
- Anyone else may hunt a target once a game day (`POST /bounties/{username}/hunt`): a street fight
  against the target's saved build that uses a street ticket and pays the usual street fish and XP.
  A win takes **every** open bounty on that target, less a 10% cut that leaves the game. At most 3
  claims a day; a target more than 3 levels below the hunter cannot be hunted.
- Unclaimed bounties go back to whoever placed them after 72 hours (`bounty_expired`).
- Open bounties you can hunt are on the "what now?" list (`bounty_board`) while tickets are left.
- Screen `/play/bounties` (More → «جایزه روی سر»), tabs hunt / place / mine. The player card shows
  the fish on a head and a «جایزه بذار» button when allowed (`canBounty`).

### Result cards, invite ladder and cosmetics

- **Cards:** `POST /share {kind, id}` makes a public link `/s/CODE` for your own night fight
  (`night`), street fight or bounty hunt (`street`), or your record (`player`). The server writes
  the snapshot; cards never show coins. `GET /share/{code}` needs no login. The public page
  `/s/[code]` shows the card, sets Open Graph tags for chat previews and links to
  `/welcome?ref=CODE`. Share buttons: night result page, a won hunt, your own player card.
- **Invite links:** `/welcome?ref=CODE` keeps the code in localStorage (`pengu.ref`) until signup
  and sends it as `referralCode`; an unknown code (`INVALID_REFERRAL`) signs up without it.
- **Invite ladder** (`GET /invite`, `POST /invite/claim`, More → «دعوت رفیق»): an invited friend
  counts when they reach level 5 and are not a linked account. Each friend pays 50 fish at level 5
  and 100 more at level 10. Tiers at 1/3/5/10 active friends pay 150/400/800/2000 fish and
  frame_ice / color_ice / frame_gold / frame_godfather. Never coins. Unclaimed rewards show on the
  "what now?" list (`invite`). The older 50-voucher reward on a friend's activation is unchanged.
- **Cosmetics** (`GET /cosmetics`, `PUT /cosmetics/style`, More → «ظاهر من»): profile frames and
  name colours, looks only. Sources: invite, season pass, events, VIP. The player card returns
  `style`; `lib/style.ts` maps keys to classes and `styleText.names` to words.

### Crime jobs, heat, police and bail («کار خلاف»، «داغی»، «وثیقه»)

- **Energy:** 10 at most, +1 every 30 minutes, worked out on read. Never sold, never given for coins.
- **Jobs** (`GET /jobs`, `POST /jobs/{key}`): 5 story chapters of 4 jobs (keys in `crime.go`, words
  and story in `jobsText`). A job costs 1-5 energy and pays fish, sometimes goods, and XP; never
  coins. Success chance = 55 + 5 × (crew score − difficulty), 20-95%, crew score =
  (muscle + lookouts) / 3 + runners / 6. Five wins master a job; mastering all four finishes the
  chapter, pays its reward once and opens the next (chapters also need level 1/3/6/10/15).
- **Heat** 0-100: a won job adds its heat, a failed one half, a raid 10; it falls 1 every 30 minutes.
  From heat 30, each job has a bust chance of heat/3 − lookouts/2 (at most 35%). Busted: 1-5 hours
  of jail, heat back to 20, the family gets `family_jailed`.
- **Jail:** no jobs and no raids (`409 JAILED`). **Night fights never look at heat or jail.**
- **Bail** (`POST /jail/{username}/bail`): 60 fish per started hour left, paid by the player or
  anyone in their family (`bailed` notification). "What now?" keys: `jobs` (energy full), `bail`.
- Screen `/play/jobs` (More → «کار خلاف»): energy and heat meters, jail card with bail, family
  members in jail, chapters with the story intro/outro.

### Family heists («سرقت باندی»)

- A boss or underboss plans one heist at a time (`POST /family/heist`): `bank_truck` (driver 1,
  muscle 2, lookout 1, 3 h, 1200 fish), `pearl_vault` (1/2/2, 5 h, 1500 fish + 30 pearls),
  `arms_depot` (2/3/2, 8 h, 2500 fish + 25 arms).
- Members take a seat (`/family/heist/join`, not from jail). Power per seat comes from the
  member's own crew: driver 3 + runners/2, muscle 2 + muscle/2, lookout 2 + lookouts/2.
- When every seat is taken an officer starts it (one start a day per family). Chance =
  40 + 3 × (power − difficulty 12/20/32), 15-90%, fixed at the start.
- At the end (resolved on any family heist read or home poll) success splits the loot evenly among
  the crew: fish and goods only, **never coins**. Everyone gets +10 heat, +15 on failure.
- Tab «سرقت» on `/play/family`; "what now?" key `heist` when a planned heist has a free seat.

### Timed events («رویداد») and the admin scheduler

- Admins with `tasks.manage` schedule events in the console (Events page; `POST /admin/v1/events`,
  `POST /admin/v1/events/{id}/cancel`), with a reason, step-up and an audit row. An event has a
  kind, a title (shown to players), a fish multiplier 100-300%, a goal in event points and a
  window of at most 14 days.
- Kinds: `street_fish` (street fight fish; win 3 / draw 2 / loss 1 points), `job_fish` (crime job
  fish; points = energy of a won job), `heist_loot` (heist loot; 10 points on success, 3 on
  failure), `bounty_hunt` (street fish of hunts; win 3, +5 when a bounty is taken). Fish only:
  **events never multiply coins or change fight power.**
- After the end, players at the goal claim `frame_event` + 200 fish; the top 10 also get
  `color_rose` + 500 fish (`POST /events/{id}/claim`, within 14 days). Cancelled events pay nothing.
- Screen `/play/events` (More → «رویدادها»); "what now?" keys `event` (one is running) and
  `event_claim` (urgent).

### Season pass («پاس فصل»)

- Every season has 30 tiers of 100 pass points. Points come from playing (`earn` in `GET /pass`:
  street fight 4, crime job 2, raid 5, build or research started 5, mission or streak claimed 10,
  family help 3 and so on), at most 300 a day, plus 15 for every night fight of the season.
- Free track: 40+10×tier fish each tier, goods at tiers 5, 15 and 25, `color_gold` at 10,
  `frame_season` at 20, 1,000 fish at 30. `POST /pass/claim` takes every reached tier at once.
- Gold track («پاس طلایی»): 300 coins once a season (`POST /pass/premium`, Idempotency-Key, ledger).
  It pays **cosmetics only** (`color_pass`, `frame_pass`, `color_pass_gold`, `frame_pass_gold`):
  no fish, no goods, no power.
- Screen `/play/pass` (More → «پاس فصل»); "what now?" key `pass`.

### Alerts outside the game (Telegram, Bale, browser push)

- `GET /notify` returns links, push state, `muted` and `quiet` (no alerts 23:30–08:00 game time,
  except `raided` and `lock_soon`). `PUT /notify {muted, quiet}` saves them.
- `POST /notify/link/{telegram|bale}` returns a one-time bot link (`t.me/<bot>?start=<code>` or
  `ble.ir/<bot>?start=<code>`, valid 30 minutes). The worker reads the bot's messages; `/stop` in
  the bot unlinks. `DELETE /notify/link/{channel}` unlinks from the game.
- Browser push: `public/sw.js` + VAPID keys (`go run ./apps/api/cmd/vapid`). The page sends the
  subscription to `POST /notify/push`.
- Every in-game alert is also sent outside (only if under 30 minutes old). Reminders, at most once a
  day each: `lock_soon` (10 minutes before lock, for players who fought this week), `energy_full`,
  `streak_risk` (after 19:00, streak ≥ 3) and `storage_full`.
- Server env: `PUBLIC_APP_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_NAME`, `BALE_BOT_TOKEN`,
  `BALE_BOT_NAME`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Without them that channel
  is simply hidden.
- Settings card on `/play/notifications`.

### Build speed-ups and VIP («ویژه»)

- Speed-up: `GET /hideout/speedup` quotes the price to finish the running build now (1 coin per
  started 5 minutes, at least 1; VIP 20% less). `POST /hideout/speedup {currency, maxPrice}`
  pays through the ledger and finishes it; 409 `PRICE_CHANGED` if the price went above what the
  player saw. Shown on the build queue screen (`/play/queue`).
- VIP: `POST /vip {currency}` buys or extends 30 days for 500 coins. While active: `frame_vip`
  and `color_vip` can be worn (they come off when it ends) and speed-ups are cheaper. VIP never
  gives a second build queue, energy, fish or fight power. Screen `/play/vip` (More → «ویژه»).
- Both say on screen that they buy looks or time only.


- **Base:** `/api/v1` on the same origin. Next rewrites `/api/*` to the Go API in development, and
  Caddy does it in production.
- **Auth:** HttpOnly cookie `pengu_session`. Always `credentials: "include"`. Nothing goes in
  localStorage.
- **Errors:** `{ code, message }`. Common codes: INVALID_REQUEST, NOT_FOUND, RATE_LIMITED,
  INSUFFICIENT_RESOURCES, REQUIREMENT_NOT_MET, BUILD_QUEUE_BUSY, ALREADY_CLAIMED, CREW_HOUSING_FULL,
  INVALID_TARGET, TARGET_SHIELDED, RAID_COOLDOWN, CREW_REQUIRED, MAX_HIDEOUTS, DISTRICT_TAKEN,
  NOT_GODFATHER, NOT_READY, TOO_MANY_OFFERS, OFFER_GONE, WORKS_MAXED, CREW_RESTING, ALL_GANGS_BEATEN,
  BOSS_DEFEATED, NO_HITS_LEFT and CHEST_OPENED.
- **Rate limits:** hideout-type actions allow 2/s per user with a burst of 5, messages 1/s with a
  burst of 5, and auth 10/min per IP. A 429 should show a calm toast ("Slow down") with no retry
  loop.
- **Idempotency-Key** is required on loadout, purchase, deposit and withdrawal calls (money and
  inventory). The client helper `idempotencyKey()` makes one. Reuse the same key when retrying the
  same intent.
- **Dates** are ISO-8601 UTC strings. Display them in the player's local time.
- **Typed client:** add every call to `apps/web/src/lib/api.ts` and every shape to
  `apps/web/src/lib/types.ts`, mirroring the contract. Never `fetch` directly from a page.

### More boards and the daily chest

- `GET /rankings?board=` adds six boards next to the fight boards on `/play/leaderboard`:
  `raiders` (raids won since Monday), `builders` (sum of all building levels), `gangs` (street
  gangs beaten), `boss` (damage to this week's district bosses), `families` (night-fight wins of the
  family's members since Monday) and `donors` (fish given to district works). Top 50 plus `me`
  (null when not on the board) and `resetsAt` for weekly boards. Ties share a place. Cached 30 s.
- Daily chest (`GET /chest`, `POST /chest/open`, screen `/play/chest`): one per game day. Odds:
  common 55% (fish), good 30% (fish + district good), rare 12% (fish + a rare good, more XP),
  legend 3% (a look only a chest gives: `frame_chest` or `color_mint`; when both are owned, three
  times the fish). Amounts grow with level. Never coins, never sold. The odds are shown on screen.
  A `chest_ready` reminder goes out from noon to players seen in the last 14 days.

### Streak freeze, comeback gift and vacation

- **Streak freeze** («یخ‌زن روزشمار»): every player holds 0–2 freezes (starts with 1, +1 at the end of
  every 7-day block). When days were missed and the freezes cover them, the streak goes on and the
  next claim uses them. `GET /progress` → `streak.freezes`, `maxFreezes`, `freezeNeeded`. Vacation
  days never count as missed.
- **Comeback gift** («هدیه‌ی برگشت»): the first visit after 3+ days away (vacation days not counted)
  pays 200 + 100 × min(days away, 10) fish, at most once every 14 days, with a `comeback_gift` alert.
- **Vacation** («مرخصی», card on `/play/profile`): `POST /vacation {days: 2..14}`. While it lasts:
  every hideout is shielded until the end, the player is left out of the night-fight lock (no coin
  stake), the streak is kept, and the player may not raid or spy (409 `ON_VACATION`).
  `POST /vacation/end` ends it early and lifts only the vacation's shield. A new vacation can start 7
  days after the last one ended (409 `VACATION_COOLDOWN` with `until`).

### Penguin expeditions («سفر پنگوئن»)

- One trip at a time (`GET /expeditions`, `POST /expeditions {dest}`, `POST /expeditions/claim`,
  screen `/play/expeditions`). The server rolls the reward at the start (±20%) and shows it only
  when the penguin is back. Amounts grow with level L:

| dest | Time | Level | Reward |
|---|---|---|---|
| harbor | 30 min | 1 | fish 60 + 15L, 3 XP |
| ice_market | 2 h | 2 | fish 150 + 40L, district good 20 + 5L, 8 XP |
| old_mine | 4 h | 5 | fish 100 + 20L, a rare good 15 + 4L, 12 XP |
| north_pole | 8 h | 10 | fish 400 + 80L, a rare good 30 + 6L, 25 XP, 5% chance of `frame_explorer` |

- The worker sends `expedition_back` when a trip ends. "What now?" shows `expedition_back` and
  `expedition_idle`. A short story line (`story`, 0–3) is picked for flavour. Never coins.

### Season champion and hall of fame («تالار افتخار»)

- When a season closes, its rank-1 player also gets `frame_champion` (cannot be bought).
- `GET /hall-of-fame` (screen `/play/hall`): top 3 of the last 12 closed seasons (from
  `season_rewards`), most season titles, best streaks, raid kings (raids won) and boss slayers (all
  boss damage). Read-only, from settled results.
- **Titles:** a player's latest top-3 season gives a title: `champion` (rank 1) or `podium` (2–3).
  `GET /players/{username}` returns `title`; `GET /district-chat` and `GET /family/chat` return
  `looks` (username → frame, nameColor, title) so chat shows a «قهرمان» / «سکو» badge and the name
  colour.

### Medal progress, sound and vibration, build finish time

- `GET /me/profile` achievements now carry `have` and `need` for every medal. The medals page shows a progress bar on locked medals that need more than one step, says «خیلی نزدیکی!» from 80%, and lists unearned medals closest-first. Keep `have/need` in step with how the server awards the medal (`progressOf` mirrors `earned` in `progress.go`, and a test checks they agree).
- Sound and vibration live in `apps/web/src/lib/feedback.ts`: call `feedback(kind)` with `tap`, `success`, `coin`, `hit`, `fail`, `open` or `legend`. Tones are made with WebAudio (no sound files), vibration uses `navigator.vibrate`. Both are on by default and players turn them off on the profile page (localStorage `pengu.sound`, `pengu.haptics`). Use them for real moments (chest opens, raids, boss hits), not on every click.
- When a build starts, the toast says what time it finishes in the player's local clock, so they know when to come back.

### Endpoint index (player API)

| Area | Method and path |
|---|---|
| Auth | POST /auth/signup, POST /auth/login, POST /auth/logout, GET /auth/me |
| Admission | GET /admission/status, GET /admission/position, POST /activation |
| Home | GET /home |
| Penguin | GET /penguin, PUT /penguin/loadout |
| Night market | GET /market/catalog, POST /market/purchase |
| Tasks | GET /tasks, POST /tasks/{taskKey}/complete |
| Battle | GET /battle/today, GET /battle/fights/{fightId} |
| Hideout | GET /hideout, GET /hideout/catalog, POST /hideout/buildings/{slot}/upgrade, POST /hideout/research/{tech}, POST /hideout/district |
| Crew | PUT /hideout/crew, POST /hideout/crew/hire, POST /hideout/crew/dismiss |
| Hideouts | GET /hideouts, POST /hideouts, POST /hideouts/{id}/select, POST /hideouts/transfer |
| Raids | GET /raids, POST /raids/{hideoutId}/scout, POST /raids/{hideoutId}/attack |
| Hall of fame | GET /hall-of-fame |
| Expeditions | GET /expeditions, POST /expeditions, POST /expeditions/claim |
| Vacation | GET /vacation, POST /vacation, POST /vacation/end |
| Boards and chest | GET /rankings?board=, GET /chest, POST /chest/open |
| PvE | GET /gangs, POST /gangs/attack, GET /boss, POST /boss/hit |
| Outside alerts | GET/PUT /notify, POST/DELETE /notify/link/{channel}, POST/DELETE /notify/push |
| War | GET /turf/live, GET /rivalries, POST /rivalries, POST /rivalries/{id}/accept, POST /rivalries/{id}/decline |
| City | GET /turf, GET /district/works, POST /district/works/donate, GET /godfather, POST /godfather/claim |
| Trade | GET /trade?good=, POST /trade/offers, POST /trade/offers/{id}/buy, POST /trade/offers/{id}/cancel |
| Social | GET/POST /messages, GET/POST /messages/{username}, GET/POST /district-chat, PUT/DELETE /blocks/{username}, GET /notifications, POST /notifications/read, GET /unread |
| Progress | GET /progress, POST /streak/claim, GET /mentor, POST /mentor/claim |
| Wallet | GET /wallet, POST /wallet/link/nonce, POST /wallet/link, POST /deposits, POST /withdrawals, POST /withdrawals/{id}/cancel |
| Rankings | GET /leaderboard?period=global\|weekly\|streak, GET /leaderboard/me |
| Dev only | POST /dev/run-fight (404 in production) |

Request and response bodies: read `packages/contracts/openapi.yaml`. It is the single source of
truth.

---

## 10. Frontend architecture

- **Stack:** Next.js **16.3** (App Router), React 19, Tailwind CSS v4, Radix primitives, lucide-react
  icons and sonner toasts. **Warning:** this Next.js version has breaking changes from what most AIs
  know. Read `apps/web/node_modules/next/dist/docs/` before using any Next API you are not sure of.
- **Two UIs side by side.** The current test UI lives in the route group `apps/web/src/app/(classic)/`
  (URLs unchanged: `/home`, `/hideout`, …) with its own layout (`(classic)/layout.tsx`: phone column
  plus the six-tab bottom nav). The **publish UI** lives under **`/play`** (`apps/web/src/app/play/`),
  built from the art handoff ("Frozen Noir", 29 pages). Do not change one UI while building the
  other. At launch the landing page will send players to `/play`.
- **Layout:** `apps/web/src/app/(classic)/<route>/page.tsx` for the classic UI. Pages are client
  components (`"use client"`) that fetch through `lib/api.ts`.
- **Bottom nav** (`components/layout/bottom-nav.tsx`) has exactly six items: Home, Hideout, City,
  Battle, Inbox (unread badge) and Wallet. Reach other screens through Home quick links and page
  headers. Do not add a seventh tab.
- **Routes:** `/` (landing), `/dev-login`, `/activate`, `/home`, `/hideout`, `/hideouts`, `/crew`,
  `/research`, `/trade`, `/raids`, `/city`, `/battle`, `/battle/result/...`, `/penguin`, `/market`,
  `/messages`, `/messages/[username]`, `/profile`, `/leaderboard`, `/wallet` and `/design-lab`
  (components showcase).
- **UI kit** (`components/ui`): badge (variants: default, outline, ice, gold, silver, success,
  danger, combat), button (primary, secondary, ghost, danger, combat, outline; sizes sm, md, lg,
  icon, icon-sm; `asChild` for links), card, dialog, input, progress, separator, sheet, skeleton,
  sonner and tabs.
- **Game components** (`components/game`): LoadingState, ErrorState, EmptyState, Countdown,
  goods.tsx (`goodMeta`, `buildingLabel`, `buildingIcon`, `compact()`, `formatDuration()`),
  DistrictWorksCard, MentorCard, GodfatherCard, PenguinRenderer, WalletBalance, cash-coin,
  voucher-coin, rarity-badge, fight-card, replay-player and others.
- **Tokens:** background, surface, surface-elevated, border, border-strong, text-primary,
  text-muted, ice, ice-dim, on-ice, cash-coin, voucher, combat, danger, success, and the rarity
  colours. Fonts: `font-display` (Space Grotesk) for titles and numbers, `font-sans` (Inter) for
  body. Easing: `ease-out-expo`.

### The /play UI (publish version)

- **Shell** (`app/play/layout.tsx`): wraps everything in `.theme-noir`, which re-points the same
  tokens to the Frozen Noir palette (background `#0B111B`, surface `#172332`, ice/accent `#89C7E4`,
  gold `#D3AC68` for main actions via `bg-gold text-on-gold`, voucher `#9774C9`, danger `#BC5055`).
  Shared components (Card, Button, Badge) pick up the new colours by themselves. Focus rings and
  reduced motion are set there too.
- **HUD** (`components/play/hud.tsx`): rank avatar, name, level and XP bar (links to profile), the
  unread bell, and five balances: fish, your district's good, know-how, coins and vouchers. Coins
  carry a «تستی» tag while `GET /home` says `fakeMoneyMode: true`; never hide it.
- **Shell data** (`components/play/shell-data.tsx`): `useShell()` gives `me`, `home`, `hideout`,
  `progress`, `unread`, `loading`, `error` ("signedOut" shows a sign-in card), `online` (offline
  banner) and `refresh()`. Call `refresh()` after any action that moves balances or XP. It re-polls
  every 30 s while the tab is visible.
- **Nav** (`components/play/play-nav.tsx`): exactly five tabs, Safehouse `/play`, City
  `/play/city`, Market `/play/market`, Battle `/play/battle`, More `/play/more`. Bottom bar below
  1024 px, side rail above. Everything else is reached from **More** (list in `playMore`, fa.ts).
- **Art** (`components/play/art.tsx`, `<Art src="buildings/headquarters" size={48} />`): PNGs in
  `apps/web/public/play/<group>/<name>.png` (buildings, characters, districts, environment,
  equipment, goods, loot, navigation, portraits, ranks, resources). Artwork only; buttons and
  controls use lucide icons. The current files are small prototype crops: when better art comes,
  replace the file under the same name.
- **Interim pages:** a `/play/...` page that is only `export { default } from
  "@/app/(classic)/.../page"` still shows the classic screen inside the new shell. Replace it with
  its handoff design; keep the URL. `ClassicLinkBridge` (in the /play layout) sends clicks on
  classic links (`/battle/...`, `/crew`, …) to their `/play` twins, so players stay in the shell.
- **Words:** shell text is in `playText` and `playMore` in `lib/fa.ts`; page text in `safehouseText`,
  `cityText`, `workshopText`, `godfatherText` and so on, one object per area.
- **Built so far:** `/play` (safehouse yard, handoff 02), `/play/building/[slot]` (03), `/play/queue`
  (04), `/play/city` (05), `/play/district` (workshop, 06), `/play/godfather` (13), `/play/market` (08-10, tabs buy/sell/mine/storage
  in `?tab=`), `/play/research` (07), `/play/crew` (11), `/play/raids` (15, `?tab=intel` for 14), `/play/hideouts` (12), `/play/battle` (battle hub: steps on the server
  countdown, stake with the test tag, plan summary, opponent, last result),
  `/play/battle/plan` (18: the four stats with steppers, cosmetic gear slots linking to the penguin,
  one card per phase instead of the reference's stances, finisher, perks, practice against
  dummies marked «فقط تمرین»; save button «آماده‌ی دعوا» saves even an unchanged default plan),
  `/play/battle/result/{id}` (19: both fighters, verdict, coins with the test tag, XP and rating,
  the replay with play/pause/scrub/speed only, why, tip, what-if analysis, revenge, verify link),
  `/play/war` (20: winner, tie, live and "nobody yet" states, district table by the server's
  `weightMilli` (the reference's win-rate formula is not used), your share from `GET /turf`
  `me.latest` with the test tag, weekly holder, revenge requests; polls every 5 s),
  `/play/penguin` (16: rank art, four cosmetic slots framed by rarity, a picker sheet per slot;
  no stat compare because gear never changes a fight; the stat tiles show the fight plan's equal
  stats from `GET /battle/build`, not the legacy `stats` of `GET /penguin`),
  `/play/more`. `/play/missions` (21 + 22: daily streak strip from `streak.week`, the mentor's ten steps
  with one Go/claim action, daily and weekly missions and the weekly chest; fish and XP only), `/play/messages` (23: private and district chat tabs, `?tab=family`; the parts live in
  `components/game/messages-parts.tsx`, shared with the classic page), `/play/messages/{username}`
  (thread with block/unblock), `/play/notifications` (24: the HUD bell opens it; new and earlier
  groups, deep links mapped to /play with `toPlay`, opening the page marks all read), `/play/achievements` (25: all medals, earned or not, with filter; the server awards them, no claim
  step and no per-medal progress in the API yet), `/play/profile` (27: rank art, level and XP from
  `GET /progress`, rank ladder, quick links, settings: language (Persian only for now), "less
  motion" saved on the device as `html.reduce-motion`, sign out via `POST /auth/logout`), `/play/leaderboard` (26: global/weekly/streak tabs, podium, "same score" tags, top 50 then 100,
  your own row pinned below when outside the list; `GET /leaderboard` is public but marks
  `isCurrentUser` when a session cookie comes with it), `/play/wallet` (28: read-only fish, test coins with reserved amount, non-withdrawable vouchers,
  ledger activity with a currency filter; deposits and withdrawals stay on the classic `/wallet`
  until real payments are allowed), `/welcome` (01: publish landing outside the /play shell: premise, 500 starting fish, the four
  districts and "placed in the least crowded one", test-money note, one Continue that signs up or
  signs in; ACTIVE players go to `/play`, others to the classic `/activate`; the /play sign-in card
  links here), `/play/night-market` (17: cosmetic gear for coins or vouchers, slot and rarity filters, refresh
  countdown from `refreshesAt`, owned marks from `GET /penguin`, a detail sheet with price, balance
  and balance after; short balance links to the wallet; no stats or effect texts because gear is
  cosmetic).
  Countdowns to the night use `<FightClock />` (server countdown from `GET /home`), never the
  device's midnight.
- Targets: 360, 390, 768 and 1440 px wide, 44 px touch targets, logical CSS (`ps-`, `me-`,
  `start-`), numbers inside `<bdi>`.

### Page pattern (copy it exactly)
```tsx
<main className="flex flex-1 flex-col gap-4 px-4 py-6">
  <header className="flex items-center justify-between">
    <div>
      <h1 className="font-display text-2xl font-bold tracking-tighter">عنوان</h1>
      <p className="text-xs text-text-muted">subtitle</p>
    </div>
    <Button asChild variant="ghost" size="sm"><Link href="/x"><Icon /> X</Link></Button>
  </header>
  ...
</main>
```
- Loading: `<LoadingState rows={n} />` inside main. Error: `<ErrorState message onRetry />` in a
  centred main. 401: `router.replace("/dev-login")`.
- Section label: `text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted`.
- Icon tile: `flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated`.
- Feedback after every action: `toast.success("…")` in Persian, or `toast.error(err.message)`
  (`ApiError.message` is already Persian, picked by `code`). Disable buttons while busy. Re-fetch or
  replace state from the response.
- Numbers: `tabular-nums` and Persian digits through `num()`, `short()`/`compact()`, `signed()`,
  `duration()` from `@/lib/fa`. Never print a number raw.
- Design for **390 px wide first**, with no horizontal scroll and touch targets of at least 32 px.

---

## 11. Screen-by-screen spec

| Route | Data | Must show | Actions |
|---|---|---|---|
| /home | /home, /me, /progress, /mentor | Fight countdown, readiness badge, daily prep, **mentor card**, quick links (hideout, city, research, trade, crew, raids, hideouts, rankings, profile), night market timer, referral code | Claim streak, mentor claim/go, (dev) run fake fight |
| /hideout | /hideout | Name (+"home") linking to /hideouts, district, goods with live ticking and per hour, capacity, 12-lot grid, build queue countdown, building sheet (effect, next cost and time, requirements, research lock) | Build or upgrade |
| /hideouts | /hideouts, /hideout, /turf | List with active/home, ship goods (shows the 5% loss), open a second hideout or what is missing | Switch, transfer, found |
| /crew | /hideout | Total/cap, idle, morale with its reasons, hire with total fish, five job steppers | Hire, dismiss idle, save jobs |
| /research | /hideout | Know-how and its rate, 3 branches, locks, costs, "ready in" estimate | Research |
| /trade | /trade?good= | Good tabs, cheapest offers, my offers, sell form with the net after the 2% fee | Buy (partial), sell, cancel |
| /raids | /raids | Attack, defence, protected amount, cooldown, shield, targets, last scout report per target, raid log | Scout, raid |
| /city | /turf, /district/works, /godfather | Countdown, stakes in coins and toman, **godfather card**, district works, last night, 4-district map, move district | Donate, claim favour, move |
| /war | /turf/live, /rivalries | Weekly holder, districts ranked by weighted score, front-line count, revenge requests; polls every 5 s | Accept or decline revenge |
| /battle/verify/{id} | /battle/fights/{id}/verify, /battle/fights/{id}, /verify/fight.wasm | Four checks with done/failed/waiting icons, seed and hash in small mono LTR text | Retry |
| /battle | /battle/today, fights | Phase, eligibility, opponent intel, latest fight, replay | Open replay |
| /penguin, /market | /penguin, /market/catalog | Stats, layers, inventory, compare deltas | Equip (before lock), buy |
| /messages | /messages, /district-chat, /notifications | Tabs: DMs, District, Alerts (every kind handled) | Send, block, mark read |
| /profile | /progress | Level/XP bar, rank and next rank, streak, achievements | Claim streak |
| /wallet | /wallet | Cash, voucher and reserved balances, toman value, deposits, withdrawals, ledger | Link wallet, deposit, withdraw |

---

## 12. Common mistakes ("سوتی") to avoid

- Showing coins as a reward for anything except fights, the turf war and activation.
- Recomputing costs from the catalog instead of using `options[].next.cost` (which includes
  discounts).
- Forgetting that the **active** hideout can differ from the **home**, for example showing the
  team district from `/hideout` instead of `/turf.me.districtId`.
- Allowing two constructions at once, or not handling `BUILD_QUEUE_BUSY`.
- Letting the client pick a fight stance, or simulating a fight. Only replay server events.
- Showing a raid as certain, or letting players raid their own district.
- Selling fish on the goods market, which is not allowed.
- Using `setInterval` polling faster than about 30 seconds for unread counts, or adding WebSockets.
- Storing the session or balances in localStorage.
- Hard-coding district names or ids when the API returns them. The table in section 1 is for
  understanding only.
- Adding new colours, fonts or component libraries.
- Copying text or art from Ikariam or any other game.
- Translating game keys (`fish_market`, `muscle` and so on). Translate only labels.
- Showing English to players: a server `message`, a building `name`, a fight log label or a
  ledger `reason`. Always look the key up in `apps/web/src/lib/fa.ts`.
- Writing formal or translated-sounding Persian (see 13.2), or a new word for a thing the glossary
  already names.
- Printing a raw number (`{x.level}`) instead of `num(x.level)`, or using `·` as a separator (it
  looks like the Persian zero «۰»; use `•`).
- Using `ml-`/`mr-`/`pl-`/`pr-`/`left-`/`right-`/`text-left`/`text-right`. Use the logical
  `ms-`/`me-`/`ps-`/`pe-`/`start-`/`end-`/`text-start`/`text-end`.

## 13. Persian UI: voice, words and right-to-left

The whole player UI is Persian and right-to-left. The owner asked for copy that reads like a real
person talking, "like a normal conversation", simple enough for a child and for a grandparent, with
no stiff or formal style and **no feeling that an AI translated it**. Treat this section as a rule,
not a suggestion. When you add a screen, write the Persian first; do not write English and translate.

### 13.1 Where the text lives

- `apps/web/src/lib/fa.ts` is the single source for game words and every text that comes from the
  server: goods, districts, buildings (name, one-line "what it is", "what each level gives"),
  research tricks, crew jobs, godfather favours, mentor steps (title, line, goal), ranks, medals,
  daily tasks, items, fight log labels, fight explanations, ledger reasons and **every API error
  code**. It also has the number and time helpers.
- The API keeps sending English (`name`, `description`, `effect`, `title`, `message`, fight
  `label`, ledger `reason`). The UI **never shows those strings**. It looks the key up in `fa.ts`
  (`buildingName[key]`, `techText(t)`, `medalText(key, …)`, `mentorStep(step)`, `favorText(f)`,
  `fightLabel(label, type)`, `fightNote(text)`, `ledgerReason(reason)`, `itemName(name)`,
  `districtName(name)`) and only falls back to the server text for a key nobody translated yet.
- `ApiError.message` is Persian, chosen by `code` through `errorText(code)`. The English server
  text is kept in `ApiError.serverMessage` for logs only. A new error code needs a new line in the
  `errors` map in `fa.ts`, in the same PR.
- Short one-off strings (a page title, a button, a toast) are written inline in the page, in Persian.
- When a number, a building effect, a favour or a mentor step changes on the server, update the
  matching line in `fa.ts` in the same PR. The comments say which Go file each block mirrors.

### 13.2 The voice

Write the way Divan writes to a friend in chat: spoken Persian (محاوره‌ای), but spelled cleanly.

1. **Spoken forms, not book forms.** «می‌خوای»، «نمی‌تونی»، «یه»، «خونه»، «اینجا»، «بریم»، «بذار».
   Not «می‌خواهید»، «نمی‌توانید»، «یک»، «منزل»، «در این قسمت».
2. **Talk to one person, as «تو».** Never «شما», never the passive «انجام شد» when you can say
   who did it: «ساختی»، «فرستادی»، «گرفتی».
3. **Everyday words a kid knows.** «ترفند» not «تحقیقات»، «نیرو» not «پرسنل»، «جنس» not «کالا»،
   «جا داره» not «ظرفیت دارد»، «تموم شد» not «تکمیل گردید»، «بالا ببر» not «ارتقا بده».
   Loan words players already use are fine: «پروفایل»، «بلاک»، «کپی».
4. **Short.** A button is 1 to 3 words. A hint is one sentence. A toast title is one short line;
   put the detail in `description`.
5. **Say what happened, then what to do.** Errors never blame the player and never show codes:
   «جنس کافی نداری. یه کم صبر کن تا جمع بشه.» not «خطا: منابع ناکافی».
6. **Warm, a little cheeky, mafia-flavoured, never rude.** «دمت گرم!»، «پدرخوانده رفیقاش رو یادش
   نمی‌ره». No insults, no slang a grandparent would not get, no emoji in copy.
7. **No AI tells.** No «لطفاً توجه داشته باشید»، «در راستای»، «به منظور»، «جهت»، «می‌باشد»،
   «گردید»، «صورت گرفت»، «فرآیند», no stacked three-word lists for rhythm, no «نه تنها … بلکه»,
   no sentences that only repeat the title. If a sentence would also fit a bank app, rewrite it.
8. **Read it out loud.** If you would not say it that way to a friend, it is wrong.

Good and bad, side by side:

| Bad (formal / translated) | Good (how we write) |
|---|---|
| ساختمان مورد نظر در حال ساخت می‌باشد | بنّاها رفتن سراغ ماهی‌فروشی |
| منابع کافی جهت ارتقا موجود نیست | جنس کافی نداری |
| عملیات با موفقیت انجام شد | ذخیره شد |
| لطفاً مجدداً تلاش نمایید | دوباره امتحان کن |
| هیچ پیامی یافت نشد | هنوز پیامی نداری |
| آیا از انتقال به این منطقه اطمینان دارید؟ | بریم حیاط آهن؟ |
| ارتقا | ببرش بالا |
| تحقیق کنید | یاد بگیر |
| ظرفیت انبار: ۲۰۰۰ | انبار از هر جنس ۲ هزار تا جا داره |
| حمله ناموفق بود | دستبرد نگرفت |

### 13.3 Glossary (use these words, always the same word for the same thing)

| Code key / English | On screen |
|---|---|
| coin (CASH_COINS) | سکه |
| voucher (VOUCHER_COINS) | ژتون |
| fish / ice / pearls / contraband / arms | ماهی / یخ / مروارید / جنس قاچاق / اسلحه |
| district good (racket good) | جنس محله |
| know-how | فوت‌وفن |
| research, tech | ترفند (page title «ترفندها», verb «یاد بگیر») |
| hideout / home hideout / active hideout | مخفیگاه / خونه / «الان اینجایی» |
| district | محله |
| family (the player) | خانواده |
| headquarters | ساختمان اصلی |
| stash house / fish market / racket | انبار مخفی / ماهی‌فروشی / کارگاه |
| speakeasy / union hall / fixer's office | کافه مخفی / پاتوق کارگرها / دفتر پارتی |
| smuggler's dock / night crew / cold storage / counting room | اسکله قاچاق / بنّاهای شب‌کار / سردخونه / اتاق حساب‌وکتاب |
| level | سطح |
| build / upgrade / lot | بساز / ببرش بالا / زمین |
| crew, penguins | نیروها، پنگوئن‌ها |
| fishers / runners / accountants / muscle / lookouts | ماهیگیرها / کارگرها / حسابدارها / قلدرها / دیده‌بان‌ها |
| morale / housing | روحیه / جا |
| raid / scout / spy report | دستبرد / جاسوسی / خبر |
| shield | در امان |
| district works | ساخت‌وساز محله |
| goods market (/trade) | بازار جنس |
| item shop (/market) | فروشگاه |
| turf war | جنگ محله‌ها |
| night fight | دعوای نصفه‌شب، دعوا |
| loadout, gear | وسایل |
| power / guard / speed / tactics | زور / دفاع / سرعت / زرنگی |
| combat rating | قدرت |
| XP | امتیاز |
| streak | روزهای پشت سر هم، «سر زدن روزانه» |
| achievement | مدال |
| mentor (Nonno Frost) | عمو یخی |
| mission | مرحله |
| godfather / favour | پدرخوانده / لطف |
| ranks: associate, soldier, capo, consigliere, underboss, boss, godfather | تازه‌وارد، سرباز، سرگروه، مشاور، معاون، رئیس، پدرخوانده |
| inbox / district chat / alerts | پیام‌ها / گپ محله / خبرها |
| wallet / deposit / withdraw | کیف پول / واریز / برداشت |
| leaderboard | بهترین‌ها |

District names are Persian on screen (`districtName()`): Old Quarter «محله قدیمی», Pearl Row
«راسته مروارید», Dockside «کنار اسکله», Iron Yard «حیاط آهن». Usernames and hideout names that
players type stay exactly as typed.

### 13.4 Numbers, time and money

- Show every number with Persian digits through the helpers in `fa.ts`: `num(1250)` «۱٬۲۵۰»,
  `short(12500)` «۱۳ هزار», `signed(-20)` «−۲۰» (wrapped so the sign stays on the left),
  `duration(3725)` «۱ ساعت و ۲ دقیقه», `timeLeft(iso)`, `ago(iso)` «۵ دقیقه پیش»,
  `dateFa(iso)` «۱۷ آذر» (Persian calendar), `clockFa(iso)`, `faDigitsOf("14:05")`.
- Use «٪» after the number («۵٪»). Try not to start a line with a number followed by «٪»; put the
  noun first: «ماهی ۵٪ بیشتر میاد».
- Money: «سکه» for coins, «تومن» for toman, «تتر» for USDT. A coin is 1,000 toman.
- Inputs accept Persian digits: always pass typed text through `digitsOnly()` before parsing. Use
  `inputMode="numeric"` text inputs, not `type="number"`.
- Separator between facts in one line: `•` (never `·`, it looks like «۰»).

### 13.5 Right-to-left layout

- `<html lang="fa" dir="rtl">` is set in `app/layout.tsx`. Do not set `dir` again on pages.
- Use logical Tailwind classes only: `ms-/me-/ps-/pe-/start-/end-/text-start/text-end/border-s/
  border-e/rounded-s/rounded-e`. Flex rows flip on their own.
- Arrows and chevrons that mean "forward" or "back" are mirrored globally in `globals.css`
  (`lucide-arrow-*`, `lucide-chevron-*`, `lucide-send*`). Keep using `ArrowRight` for "go" and
  `ArrowLeft` for "back"; the CSS flips them. Do not flip them again by hand.
- `Progress` fills from the right in RTL (already handled in `components/ui/progress.tsx`).
- Letter spacing is forced to 0 in RTL because it breaks joined Persian letters; `uppercase` has
  no effect on Persian. Do not rely on either for emphasis.
- Fonts: Vazirmatn (Persian) is loaded with `next/font` next to Space Grotesk and Inter; the
  `--font-display` and `--font-sans` stacks fall through to it. Do not add another font.
- A username or other Latin text inside a Persian sentence is fine as is. Wrap it in `<bdi>` only
  if it starts or ends with punctuation and jumps to the wrong side.

### 13.6 Checklist before you ship a screen

1. No English word visible anywhere, including toasts, empty states, `aria-label`, `placeholder`,
   `alt` and `title`.
2. Every game word matches the glossary in 13.3.
3. Every number goes through a helper and shows Persian digits.
4. No `ml-`, `mr-`, `pl-`, `pr-`, `left-`, `right-`, `text-left`, `text-right` classes.
5. Every API text goes through `fa.ts`; any new error code has a Persian line.
6. Read each sentence aloud. It sounds like a friend talking, not a form.

## 14. Running it locally

```bash
make db-up && make migrate-up   # Postgres + migrations (000001…000021)
make wasm                       # fight engine for the /battle/verify page
make dev-api                    # :8080
make dev-web                    # :3000
make dev-worker                 # nightly lock/fight + build completion
```
Open `/dev-login` and use any username and password. On `/activate`, paste `0x` + 64 hex characters.
"DEV: Run Fake Fight" on Home runs a whole night with seven bots.

## 15. Where things live in the code

| Topic | File |
|---|---|
| Contract | packages/contracts/openapi.yaml |
| Rules | docs/PROJECT_RULES.md |
| Buildings and formulas | apps/api/internal/hideout/catalog.go |
| Research | apps/api/internal/hideout/research.go |
| Crew and morale | apps/api/internal/hideout/crew.go |
| Raids and scouting | apps/api/internal/hideout/raid.go |
| Second hideout | apps/api/internal/hideout/expansion.go |
| Godfather | apps/api/internal/hideout/godfather.go |
| District works | apps/api/internal/hideout/works.go |
| Trade | apps/api/internal/hideout/trade.go |
| Mentor, achievements, streak | apps/api/internal/progress/ |
| Fight engine | apps/api/internal/fight/fight.go (WebAssembly wrapper: apps/api/cmd/fightwasm) |
| Linked accounts, tank-watch | apps/api/internal/integrity/, apps/api/internal/store/integrity.go |
| Night and turf settlement | apps/api/internal/night/ |
| Routes | apps/api/internal/httpapi/router.go |
| Retention and funnel | apps/api/internal/httpapi/analytics.go |
| Families | apps/api/internal/family/family.go, apps/api/internal/httpapi/family.go |
| Admin game tools, bans, mutes | apps/api/internal/httpapi/admin_game.go, apps/api/internal/admin/service.go |
| Admin console and tours | admin/src/app/(console)/, admin/src/lib/tours.ts, admin/src/components/tour.tsx |
| Web client and types | apps/web/src/lib/api.ts, apps/web/src/lib/types.ts |

When you change a rule or number in the code, update this guide in the same pull request.
