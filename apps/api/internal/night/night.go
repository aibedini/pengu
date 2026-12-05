// Package night implements the PENGU night cycle: the 23:55 lock phase
// (loadout locks + stake escrow) and the 00:00 run (snapshots,
// matchmaking, deterministic simulation, settlement). Every step is
// exactly-once via ledger idempotency keys, unique constraints, and the
// fights.settled_at conditional update, so a night is safe to re-run.
package night

import (
	"context"
	"errors"
	"fmt"
	"log"
	"math"
	"sort"
	"sync/atomic"
	"time"

	"github.com/jackc/pgx/v5"
	"golang.org/x/sync/errgroup"

	"pengu/internal/config"
	"pengu/internal/fight"
	"pengu/internal/hideout"
	"pengu/internal/integrity"
	"pengu/internal/league"
	"pengu/internal/ledger"
	"pengu/internal/match"
	"pengu/internal/social"
	"pengu/internal/store"
)

// XP rewards per fight outcome.
const (
	XPWin  = 25
	XPLoss = 10
	XPDraw = 15
)

// Practice-night fish rewards (never coins).
const (
	PracticeFishWin  = 30
	PracticeFishDraw = 20
	PracticeFishLoss = 10
)

// Service runs the night cycle.
type Service struct {
	cfg     config.Config
	store   *store.Store
	ledger  *ledger.Service
	hideout *hideout.Service
}

// New builds a Service.
func New(cfg config.Config, st *store.Store, lg *ledger.Service) *Service {
	return &Service{cfg: cfg, store: st, ledger: lg, hideout: hideout.New(st.Pool())}
}

func nightString(t time.Time) string { return t.Format("2006-01-02") }

// prepDayFor returns the date whose prep points count for the given fight
// night (the day before the 00:00 fight).
func prepDayFor(night string) string {
	d, err := time.Parse("2006-01-02", night)
	if err != nil {
		return night
	}
	return nightString(d.AddDate(0, 0, -1))
}

// LockPhase locks loadouts and escrows stakes for every eligible player
// (ACTIVE admission + player_stats + cash >= stake) for the given night.
// Per-player failures (e.g. insufficient funds) are skipped, not fatal.
func (s *Service) LockPhase(ctx context.Context, night time.Time) (locked, skipped int, err error) {
	players, err := s.store.ListActivePlayerIDs(ctx)
	if err != nil {
		return 0, 0, err
	}
	return s.LockPlayers(ctx, night, players)
}

// LockPlayers locks only the supplied users. Production uses LockPhase;
// development fixtures use this narrower entry point so unrelated active
// accounts are never pulled into a fake bracket.
func (s *Service) LockPlayers(ctx context.Context, night time.Time, players []string) (locked, skipped int, err error) {
	nightStr := nightString(night)
	stake := s.cfg.FightStakeCoins

	for _, userID := range players {
		ok, err := s.lockOne(ctx, userID, nightStr, stake)
		if err != nil {
			log.Printf("night: lock %s: %v", userID, err)
			skipped++
			continue
		}
		if ok {
			locked++
		} else {
			skipped++
		}
	}
	// Commit to tonight's secret before any fight exists (commit-reveal).
	if _, err := s.store.EnsureNightSecret(ctx, nightStr); err != nil {
		return locked, skipped, err
	}
	if err := s.store.MarkNightLocked(ctx, nightStr); err != nil {
		return locked, skipped, err
	}
	return locked, skipped, nil
}

// lockOne locks one player's loadout and escrows their stake atomically.
// Returns false when the player can't cover the stake.
func (s *Service) lockOne(ctx context.Context, userID, night string, stake int64) (bool, error) {
	// A new fighter's first nights are practice: no stake, no turf.
	if fights, err := s.store.RatedFights(ctx, userID); err != nil {
		return false, err
	} else if fights < s.cfg.PracticeNights {
		return s.store.LockPractice(ctx, userID, night)
	}
	bal, err := s.ledger.Balances(ctx, userID)
	if err != nil {
		return false, err
	}
	if bal.CashCoins < stake {
		return false, nil
	}

	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck // no-op after Commit

	acct, err := s.ledger.EnsureUserAccount(ctx, tx, userID, ledger.CurrencyCash)
	if err != nil {
		return false, err
	}
	// stake:{night}:{user_id} makes the escrow exactly-once per night.
	posted, err := s.ledger.Post(ctx, tx, "stake:"+night+":"+userID, "fight_stake",
		map[string]any{"user_id": userID, "night": night, "amount": stake},
		[]ledger.Entry{
			{AccountID: acct, Amount: -stake},
			{AccountID: ledger.SystemEscrowCashID, Amount: stake},
		},
	)
	if errors.Is(err, ledger.ErrInsufficientFunds) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if err := s.store.InsertLoadoutLock(ctx, tx, userID, night); err != nil {
		return false, err
	}
	if err := s.enlistTurf(ctx, tx, userID, night, acct, bal.CashCoins-stake); err != nil {
		return false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return false, err
	}
	return !posted.Existing, nil
}

// RunNight executes the 00:00 pipeline for a fight night: snapshots,
// matchmaking, simulation, settlement, refunds, audit. Safe to re-run:
// already-fought players are excluded, settlement is exactly-once, and a
// completed run short-circuits.
func (s *Service) RunNight(ctx context.Context, night time.Time) error {
	nightStr := nightString(night)

	run, err := s.store.GetNightRun(ctx, nightStr)
	if err == nil && run.CompletedAt != nil {
		return nil // already done
	}
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if err := s.store.StartNightRun(ctx, nightStr); err != nil {
		return err
	}

	locked, err := s.store.LockedPlayerIDs(ctx, nightStr)
	if err != nil {
		return err
	}
	fought, err := s.store.PlayersWithFightTonight(ctx, nightStr)
	if err != nil {
		return err
	}
	// On a retried run, players already refunded must not be re-paired.
	refundedAlready, err := s.store.RefundedPlayersTonight(ctx, nightStr)
	if err != nil {
		return err
	}
	for id := range refundedAlready {
		fought[id] = true
	}

	secret, err := s.store.EnsureNightSecret(ctx, nightStr)
	if err != nil {
		return err
	}

	// Snapshot every locked player not already fought tonight. In v2 the
	// fight uses only the saved build (equal 40-point budget); items are
	// cosmetic and recorded for display.
	prepDay := prepDayFor(nightStr)
	statsByUser := map[string]store.CombatStats{}
	buildByUser := map[string]fight.Build{}
	for _, userID := range locked {
		if fought[userID] {
			continue
		}
		cs, err := s.store.GetCombatStats(ctx, userID, prepDay)
		if err != nil {
			log.Printf("night: combat stats %s: %v", userID, err)
			continue
		}
		build, err := s.buildForFight(ctx, nightStr, userID, cs.Level)
		if err != nil {
			log.Printf("night: build %s: %v", userID, err)
			continue
		}
		cs.CombatRating = fight.CombatRating(build)
		statsByUser[userID] = cs
		buildByUser[userID] = build
		loadoutSnapshot := map[string]any{
			"itemNames": cs.EquippedItemNames,
			"build":     build,
		}
		if err := s.store.InsertSnapshot(ctx, nightStr, cs, loadoutSnapshot); err != nil {
			return err
		}
	}

	// Pairs fixed at the planning hour win; without them (pairing never
	// ran, e.g. a dev night) matchmake now from the snapshots just written.
	pairs, unmatched, err := s.pairsForRun(ctx, nightStr, statsByUser)
	if err != nil {
		return err
	}

	// Simulate and settle the fights in parallel. Each fight touches only
	// its own two fighters (the ledger is append-only), so fights do not
	// contend; one failure stops the rest and the run is retried.
	settled, err := s.settleAll(ctx, nightStr, secret.Secret, pairs, statsByUser, buildByUser)
	if err != nil {
		return err
	}

	// Refund unmatched players' stakes.
	refunded := 0
	for _, c := range unmatched {
		if err := s.refundStake(ctx, nightStr, c.UserID); err != nil {
			return fmt.Errorf("night: refund %s: %w", c.UserID, err)
		}
		refunded++
	}

	// Turf war: settle the district pot once every fight is in.
	turf, err := s.SettleTurf(ctx, nightStr)
	if err != nil {
		return fmt.Errorf("night: turf: %w", err)
	}

	stats := map[string]any{
		"locked":   len(locked),
		"fights":   settled,
		"refunded": refunded,
		"turf":     turf,
	}
	if err := s.store.CompleteNightRun(ctx, nightStr, stats); err != nil {
		return err
	}
	// Every fight is settled: publish the secret so seeds can be checked.
	if err := s.store.RevealNightSecret(ctx, nightStr); err != nil {
		return err
	}
	if err := s.CloseSeasons(ctx, nightStr); err != nil {
		log.Printf("night: close seasons: %v", err)
	}
	if n, err := s.tankWatch(ctx, nightStr); err != nil {
		log.Printf("night: tank-watch %s: %v", nightStr, err)
	} else {
		stats["riskFlags"] = n
	}
	return s.store.InsertAuditLog(ctx, nil, "night_run", "night", nightStr, stats)
}

// nightWorkers is how many fights settle at once.
func (s *Service) nightWorkers() int {
	n := s.cfg.NightWorkers
	if limit := int(s.store.Pool().Config().MaxConns) / 2; n > limit {
		n = limit
	}
	if n < 1 {
		n = 1
	}
	return n
}

func (s *Service) settleAll(ctx context.Context, night, secret string, pairs []match.Pairing,
	statsByUser map[string]store.CombatStats, buildByUser map[string]fight.Build) (int, error) {
	g, gctx := errgroup.WithContext(ctx)
	g.SetLimit(s.nightWorkers())
	var settled atomic.Int64
	for _, p := range pairs {
		a, b := statsByUser[p.A.UserID], statsByUser[p.B.UserID]
		g.Go(func() error {
			if err := s.runFight(gctx, night, secret, a, b, buildByUser[a.UserID], buildByUser[b.UserID]); err != nil {
				return fmt.Errorf("night: fight %s vs %s: %w", a.UserID, b.UserID, err)
			}
			settled.Add(1)
			return nil
		})
	}
	err := g.Wait()
	return int(settled.Load()), err
}

// CloseSeasons writes the end-of-season rewards of every season that
// finished before this night and tells each rewarded fighter. Safe to call
// every night: each season closes once.
func (s *Service) CloseSeasons(ctx context.Context, night string) error {
	last, err := s.store.LastClosedSeason(ctx)
	if err != nil {
		return err
	}
	for season := last + 1; season < league.SeasonOf(night); season++ {
		paid, err := s.store.CloseSeason(ctx, season)
		if err != nil {
			return err
		}
		for _, uid := range paid {
			if err := social.Notify(ctx, s.store.Pool(), uid, social.KindSeasonReward, map[string]any{"season": season}); err != nil {
				log.Printf("night: notify season reward %s: %v", uid, err)
			}
		}
	}
	return nil
}

// TankWatchNights is how far back the tank-watch looks.
const TankWatchNights = 14

// tankWatch flags fighters who may be losing on purpose, for admin review.
func (s *Service) tankWatch(ctx context.Context, night string) (int, error) {
	history, err := s.store.StakedNightHistory(ctx, night, TankWatchNights)
	if err != nil {
		return 0, err
	}
	shared, err := s.store.SharedIPPairs(ctx, night)
	if err != nil {
		return 0, err
	}
	flags := integrity.TankWatch(night, history, func(a, b string) bool { return shared[[2]string{a, b}] })
	return s.store.InsertRiskFlags(ctx, night, flags)
}

// pairsForRun returns tonight's fights among the given fighters: the pairs
// fixed at the planning hour when they exist (a pair whose other side is
// gone leaves the remaining fighter unmatched and refunded), else a fresh
// matchmaking.
func (s *Service) pairsForRun(ctx context.Context, night string, statsByUser map[string]store.CombatStats) ([]match.Pairing, []match.Candidate, error) {
	fixed, err := s.store.NightPairs(ctx, night)
	if err != nil {
		return nil, nil, err
	}
	if len(fixed) == 0 {
		return s.matchmake(ctx, night, statsByUser)
	}
	var pairs []match.Pairing
	paired := map[string]bool{}
	for _, fp := range fixed {
		a, okA := statsByUser[fp.UserA]
		b, okB := statsByUser[fp.UserB]
		if okA && okB {
			pairs = append(pairs, match.Pairing{A: match.Candidate{UserID: a.UserID}, B: match.Candidate{UserID: b.UserID}})
			paired[a.UserID], paired[b.UserID] = true, true
		}
	}
	var unmatched []match.Candidate
	for id := range statsByUser {
		if !paired[id] {
			unmatched = append(unmatched, match.Candidate{UserID: id})
		}
	}
	sort.Slice(unmatched, func(i, j int) bool { return unmatched[i].UserID < unmatched[j].UserID })
	return pairs, unmatched, nil
}

// matchmake pairs fighters. Each player's team is the district they locked
// in for (turf_members); rivals are preferred.
func (s *Service) matchmake(ctx context.Context, night string, statsByUser map[string]store.CombatStats) ([]match.Pairing, []match.Candidate, error) {
	teams, err := s.teamsTonight(ctx, night)
	if err != nil {
		return nil, nil, err
	}
	practice, err := s.store.PracticePlayers(ctx, night)
	if err != nil {
		return nil, nil, err
	}
	// Linked accounts (one person, many accounts) never fight each other.
	if _, err := s.store.RebuildClusters(ctx); err != nil {
		return nil, nil, err
	}
	clusters, err := s.store.ClusterMap(ctx)
	if err != nil {
		return nil, nil, err
	}
	ids := make([]string, 0, len(statsByUser))
	for id := range statsByUser {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	candidates := make([]match.Candidate, 0, len(ids))
	for _, id := range ids {
		cs := statsByUser[id]
		candidates = append(candidates, match.Candidate{
			UserID: cs.UserID, MMR: cs.MMR, CombatRating: cs.CombatRating, Level: cs.Level,
			Team: teams[cs.UserID], Practice: practice[cs.UserID], Cluster: clusters[cs.UserID],
		})
	}
	recent := map[string]map[string]bool{}
	for _, c := range candidates {
		opp, err := s.store.RecentOpponents(ctx, c.UserID, night, match.RecentNights)
		if err != nil {
			return nil, nil, err
		}
		recent[c.UserID] = opp
	}

	// Revenge rematches the target accepted go first. They ignore the
	// recent-opponent and rating-gap rules (both fighters agreed) but keep
	// every other fairness rule.
	pairs, candidates, err := s.rivalryPairs(ctx, night, candidates)
	if err != nil {
		return nil, nil, err
	}

	// Each district's front line (its best-rated fighters) meets other
	// front lines first; the rest, and front-liners left over, are paired
	// as usual.
	front := frontLine(candidates)
	if err := s.store.SetFrontLine(ctx, night, front); err != nil {
		return nil, nil, err
	}
	isFront := make(map[string]bool, len(front))
	for _, id := range front {
		isFront[id] = true
	}
	var frontCands, rest []match.Candidate
	for _, c := range candidates {
		if isFront[c.UserID] {
			frontCands = append(frontCands, c)
		} else {
			rest = append(rest, c)
		}
	}
	fp, fLeft := match.Pair(frontCands, recent)
	pairs = append(pairs, fp...)
	rp, unmatched := match.Pair(append(rest, fLeft...), recent)
	pairs = append(pairs, rp...)
	return pairs, unmatched, nil
}

// frontLine picks, for every district, its FrontLineSize best-rated
// staked fighters (practice fighters never stand on the front line).
func frontLine(cands []match.Candidate) []string {
	byTeam := map[int][]match.Candidate{}
	for _, c := range cands {
		if c.Team != 0 && !c.Practice {
			byTeam[c.Team] = append(byTeam[c.Team], c)
		}
	}
	var out []string
	for _, list := range byTeam {
		sort.SliceStable(list, func(i, j int) bool {
			if list[i].MMR != list[j].MMR {
				return list[i].MMR > list[j].MMR
			}
			return list[i].UserID < list[j].UserID
		})
		for i := 0; i < len(list) && i < FrontLineSize; i++ {
			out = append(out, list[i].UserID)
		}
	}
	sort.Strings(out)
	return out
}

// rivalryPairs pairs accepted revenge rematches whose two fighters are both
// in tonight's pool and may fairly meet, and marks them used. It returns
// the pairs and the candidates still free.
func (s *Service) rivalryPairs(ctx context.Context, night string, cands []match.Candidate) ([]match.Pairing, []match.Candidate, error) {
	rivals, err := s.store.AcceptedRivalries(ctx)
	if err != nil || len(rivals) == 0 {
		return nil, cands, err
	}
	pool := make(map[string]match.Candidate, len(cands))
	for _, c := range cands {
		pool[c.UserID] = c
	}
	var pairs []match.Pairing
	for _, r := range rivals {
		a, okA := pool[r.ChallengerID]
		b, okB := pool[r.TargetID]
		if !okA || !okB {
			continue
		}
		// Both sides agreed to the rematch, so the hidden-rating gap is
		// waived (one night of a new fighter's rating moves a lot); level,
		// practice and linked-account rules still hold.
		bSameRating := b
		bSameRating.MMR = a.MMR
		if !match.Compatible(a, bSameRating, nil) {
			continue
		}
		if err := s.store.MarkRivalryUsed(ctx, r.ID, night); err != nil {
			return nil, nil, err
		}
		pairs = append(pairs, match.Pairing{A: a, B: b})
		delete(pool, a.UserID)
		delete(pool, b.UserID)
	}
	left := make([]match.Candidate, 0, len(pool))
	for _, c := range cands {
		if _, ok := pool[c.UserID]; ok {
			left = append(left, c)
		}
	}
	return pairs, left, nil
}

// PairNight fixes tonight's opponents at the planning hour, after the lock
// phase escrowed stakes. Every fighter sees their opponent until the build
// lock. Exactly-once: a night is paired at most one time.
func (s *Service) PairNight(ctx context.Context, night time.Time) (pairs, unmatched int, err error) {
	nightStr := nightString(night)
	if done, err := s.store.IsNightPaired(ctx, nightStr); err != nil || done {
		return 0, 0, err
	}
	locked, err := s.store.LockedPlayerIDs(ctx, nightStr)
	if err != nil {
		return 0, 0, err
	}
	prepDay := prepDayFor(nightStr)
	statsByUser := map[string]store.CombatStats{}
	for _, userID := range locked {
		cs, err := s.store.GetCombatStats(ctx, userID, prepDay)
		if err != nil {
			log.Printf("night: pair stats %s: %v", userID, err)
			continue
		}
		cs.CombatRating = fight.StatBudget
		statsByUser[userID] = cs
	}
	ps, um, err := s.matchmake(ctx, nightStr, statsByUser)
	if err != nil {
		return 0, 0, err
	}
	rows := make([]store.NightPair, 0, len(ps))
	for _, p := range ps {
		rows = append(rows, store.NightPair{UserA: p.A.UserID, UserB: p.B.UserID})
	}
	if _, err := s.store.InsertNightPairs(ctx, nightStr, rows); err != nil {
		return 0, 0, err
	}
	for _, p := range ps {
		for _, uid := range []string{p.A.UserID, p.B.UserID} {
			if err := social.Notify(ctx, s.store.Pool(), uid, social.KindOpponentReady, map[string]any{"night": nightStr}); err != nil {
				log.Printf("night: notify opponent %s: %v", uid, err)
			}
		}
	}
	return len(ps), len(um), nil
}

// FreezeBuilds stores every locked fighter's build at the build lock, so a
// late night run (catch-up after a restart) still uses the 23:55 builds.
func (s *Service) FreezeBuilds(ctx context.Context, night time.Time) (int, error) {
	nightStr := nightString(night)
	locked, err := s.store.LockedPlayerIDs(ctx, nightStr)
	if err != nil {
		return 0, err
	}
	n := 0
	for _, userID := range locked {
		level := 1
		if ps, err := s.store.GetPlayerStats(ctx, userID); err == nil {
			level = ps.Level
		}
		b, err := s.currentBuild(ctx, userID, level)
		if err != nil {
			return n, err
		}
		if err := s.store.FreezeNightBuild(ctx, nightStr, userID, b); err != nil {
			return n, err
		}
		n++
	}
	return n, s.store.MarkBuildsFrozen(ctx, nightStr)
}

// buildForFight loads the player's saved build and fits it to the rules
// for their level (perk slots). An invalid build falls back to the default.
func (s *Service) buildForFight(ctx context.Context, night, userID string, level int) (fight.Build, error) {
	if b, ok, err := s.store.NightBuild(ctx, night, userID); err != nil || ok {
		return b, err
	}
	return s.currentBuild(ctx, userID, level)
}

// currentBuild is the player's saved build fitted to their level (perk
// slots) and to what they have unlocked.
func (s *Service) currentBuild(ctx context.Context, userID string, level int) (fight.Build, error) {
	b, _, err := s.store.GetFightBuild(ctx, userID)
	if err != nil {
		return fight.Build{}, err
	}
	b.UserID = userID
	nights, street, err := s.store.FightCounts(ctx, userID)
	if err != nil {
		return fight.Build{}, err
	}
	u, _ := fight.UnlocksFor(level, nights, street)
	return u.Fit(b.Normalize(fight.PerkSlots(level))), nil
}

// runFight creates, simulates and settles one fight.
func (s *Service) runFight(ctx context.Context, night, secret string, a, b store.CombatStats, buildA, buildB fight.Build) error {
	fightID, err := store.NewUUID()
	if err != nil {
		return err
	}
	seed := fight.Seed(secret, fightID, a.UserID, b.UserID)
	outcome := fight.Simulate(seed, buildA, buildB)

	// Persist fight + participants + replay events.
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	if _, err := s.store.CreateFight(ctx, tx, fightID, night, seed, fight.ConfigVersion); err != nil {
		return err
	}
	if err := s.store.SetFightInputs(ctx, tx, fightID, map[string]any{
		"player": buildA, "opponent": buildB,
	}); err != nil {
		return err
	}
	if err := s.store.InsertFightPlayer(ctx, tx, fightID, a.UserID, "PLAYER"); err != nil {
		return err
	}
	if err := s.store.InsertFightPlayer(ctx, tx, fightID, b.UserID, "OPPONENT"); err != nil {
		return err
	}
	types := make([]string, len(outcome.Events))
	actors := make([]string, len(outcome.Events))
	data := make([]map[string]any, len(outcome.Events))
	for i, e := range outcome.Events {
		types[i], actors[i], data[i] = e.Type, e.Actor, e.Data
	}
	if err := s.store.InsertFightEvents(ctx, tx, fightID, types, actors, data); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}

	return s.settleFight(ctx, night, fightID, a, b, buildA, buildB, outcome)
}

// settleFight pays out from escrow, applies xp/rating deltas and stamps
// the fight settled — all in one exactly-once transaction.
func (s *Service) settleFight(ctx context.Context, night, fightID string, a, b store.CombatStats, buildA, buildB fight.Build, o fight.Outcome) error {
	explanationsA, recommendationA := fight.Explain(buildA, buildB, o)
	explanationsB, recommendationB := fight.Explain(buildB, buildA, fight.Mirror(o))

	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	// Exactly-once: a fight that is already settled short-circuits here.
	ok, err := s.store.MarkFightSettled(ctx, tx, fightID, explanationsA, recommendationA)
	if err != nil {
		return err
	}
	if !ok {
		return nil
	}

	practice, err := s.store.IsPractice(ctx, night, a.UserID)
	if err != nil {
		return err
	}
	if practice {
		if err := s.applyOutcome(ctx, tx, night, fightID, a, b, o.Result, 0, 0, mirrorResult(o.Result), true,
			participantNarrative{explanationsA, recommendationA}, participantNarrative{explanationsB, recommendationB}); err != nil {
			return err
		}
		return tx.Commit(ctx)
	}

	// Payouts from escrow (winner/loser or draw split).
	stake := s.cfg.FightStakeCoins
	var payoutA, payoutB int64
	switch o.Result {
	case fight.Win:
		payoutA, payoutB = s.cfg.FightWinnerPayout, s.cfg.FightLoserPayout
	case fight.Loss:
		payoutA, payoutB = s.cfg.FightLoserPayout, s.cfg.FightWinnerPayout
	default:
		payoutA, payoutB = s.cfg.FightDrawPayout, s.cfg.FightDrawPayout
	}
	acctA, err := s.ledger.EnsureUserAccount(ctx, tx, a.UserID, ledger.CurrencyCash)
	if err != nil {
		return err
	}
	acctB, err := s.ledger.EnsureUserAccount(ctx, tx, b.UserID, ledger.CurrencyCash)
	if err != nil {
		return err
	}
	if _, err := s.ledger.Post(ctx, tx, "settle:"+fightID, "fight_settlement",
		map[string]any{"fight_id": fightID, "night": night, "user_ids": []string{a.UserID, b.UserID}},
		[]ledger.Entry{
			{AccountID: acctA, Amount: payoutA},
			{AccountID: acctB, Amount: payoutB},
			{AccountID: ledger.SystemEscrowCashID, Amount: -(payoutA + payoutB)},
		},
	); err != nil {
		return err
	}

	// Outcome deltas per side.
	if err := s.applyOutcome(ctx, tx, night, fightID, a, b, o.Result, payoutA-stake, payoutB-stake, mirrorResult(o.Result), false,
		participantNarrative{explanationsA, recommendationA}, participantNarrative{explanationsB, recommendationB}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// applyOutcome writes per-player deltas, xp and Elo updates for both
// sides. payoutB is passed through for B's coins delta.
type participantNarrative struct {
	explanation    []string
	recommendation *string
}

func mirrorResult(r string) string {
	switch r {
	case fight.Win:
		return fight.Loss
	case fight.Loss:
		return fight.Win
	}
	return fight.Draw
}

// applyOutcome writes both sides' results: coins delta, XP, the hidden
// Glicko-2 rating, season league points and the notification. Practice
// fights pay fish instead of coins.
func (s *Service) applyOutcome(ctx context.Context, tx pgx.Tx, night, fightID string, a, b store.CombatStats, resultA string, netA, netB int64, resultB string, practice bool, narrativeA, narrativeB participantNarrative) error {
	gA, err := s.store.GetGlicko(ctx, a.UserID, night)
	if err != nil {
		return err
	}
	gB, err := s.store.GetGlicko(ctx, b.UserID, night)
	if err != nil {
		return err
	}
	season := league.SeasonOf(night)

	type side struct {
		userID    string
		result    string
		net       int64
		me, opp   match.Glicko
		narrative participantNarrative
	}
	sides := []side{
		{a.UserID, resultA, netA, gA, gB, narrativeA},
		{b.UserID, resultB, netB, gB, gA, narrativeB},
	}
	for _, sd := range sides {
		var xp int64
		var score float64
		var fish int64
		switch sd.result {
		case fight.Win:
			xp, score, fish = XPWin, 1, PracticeFishWin
		case fight.Loss:
			xp, score, fish = XPLoss, 0, PracticeFishLoss
		default:
			xp, score, fish = XPDraw, 0.5, PracticeFishDraw
		}
		next := sd.me.Update(sd.opp, score)
		delta := int(math.Round(next.Rating - sd.me.Rating))
		if err := s.store.UpdateFightPlayerResult(ctx, tx, fightID, sd.userID, sd.result, sd.net, xp, delta, sd.narrative.explanation, sd.narrative.recommendation); err != nil {
			return err
		}
		if err := s.store.AddXP(ctx, tx, sd.userID, int(xp)); err != nil {
			return err
		}
		payload := map[string]any{"fightId": fightID, "result": sd.result, "coinsDelta": sd.net, "xp": xp}
		if practice {
			if err := s.hideout.AddGoods(ctx, tx, sd.userID, map[string]int64{hideout.Fish: fish}); err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
			payload["practice"], payload["fish"] = true, fish
		} else {
			// League points only move on real nights.
			if err := s.store.AddLeaguePoints(ctx, tx, season, sd.userID, match.LeaguePointsDelta(sd.me.Expected(sd.opp), score), sd.result); err != nil {
				return err
			}
		}
		if err := social.Notify(ctx, tx, sd.userID, social.KindFightResult, payload); err != nil {
			return err
		}
		if err := s.store.SaveGlicko(ctx, tx, sd.userID, night, next, sd.result); err != nil {
			return err
		}
	}
	return nil
}

// refundStake returns an unmatched player's escrowed stake.
func (s *Service) refundStake(ctx context.Context, night, userID string) error {
	if practice, err := s.store.IsPractice(ctx, night, userID); err != nil || practice {
		return err // practice fighters staked nothing
	}
	stake := s.cfg.FightStakeCoins
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	acct, err := s.ledger.EnsureUserAccount(ctx, tx, userID, ledger.CurrencyCash)
	if err != nil {
		return err
	}
	// refund:{night}:{user_id} makes the refund exactly-once.
	if _, err := s.ledger.Post(ctx, tx, "refund:"+night+":"+userID, "fight_stake_refund",
		map[string]any{"user_id": userID, "night": night, "amount": stake},
		[]ledger.Entry{
			{AccountID: acct, Amount: stake},
			{AccountID: ledger.SystemEscrowCashID, Amount: -stake},
		},
	); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
