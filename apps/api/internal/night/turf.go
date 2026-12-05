package night

import (
	"context"
	"errors"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"

	"pengu/internal/ledger"
	"pengu/internal/social"
	"pengu/internal/store"
)

// Turf outcomes stored on turf_members.
const (
	TurfWon      = "WON"
	TurfLost     = "LOST"
	TurfRefunded = "REFUNDED"
)

// enlistTurf escrows the player's turf stake and freezes their district
// for the night, inside the lock transaction. Players without a hideout,
// or who can't cover the turf stake on top of the fight stake, fight
// without a team. Exactly-once via turfstake:{night}:{user_id}.
func (s *Service) enlistTurf(ctx context.Context, tx pgx.Tx, userID, night, acct string, cashLeft int64) error {
	stake := s.cfg.TurfStakeCoins
	if stake <= 0 || cashLeft < stake {
		return nil
	}
	// A family that just moved does not count for its new district yet.
	district, err := s.store.DistrictForTurf(ctx, tx, userID, time.Now())
	if err != nil || district == 0 {
		return err
	}
	_, err = s.ledger.Post(ctx, tx, "turfstake:"+night+":"+userID, "turf_stake",
		map[string]any{"user_id": userID, "night": night, "district_id": district, "amount": stake},
		[]ledger.Entry{
			{AccountID: acct, Amount: -stake},
			{AccountID: ledger.SystemEscrowCashID, Amount: stake},
		},
	)
	if errors.Is(err, ledger.ErrInsufficientFunds) {
		return nil
	}
	if err != nil {
		return err
	}
	return s.store.InsertTurfMember(ctx, tx, night, userID, district, stake)
}

// teamsTonight maps each enlisted player to their district for the night.
func (s *Service) teamsTonight(ctx context.Context, night string) (map[string]int, error) {
	members, err := s.store.TurfMembers(ctx, night)
	if err != nil {
		return nil, err
	}
	out := make(map[string]int, len(members))
	for _, m := range members {
		out[m.UserID] = m.DistrictID
	}
	return out, nil
}

// TurfStanding is one district's tally for a night (pure, testable).
type TurfStanding struct {
	DistrictID int
	Members    []string // fighters with a settled fight
	Wins       int
	Draws      int
	Losses     int
	ScoreMilli int
	// Weight is the number of fights counted: a front-line fight counts
	// twice. 0 means one per member.
	Weight int
}

// TurfShrinkFights is how many average (50%) fights are added to every
// district's score, so a district with 2 lucky fighters cannot beat one
// with 40 solid fighters on a raw win rate.
const TurfShrinkFights = 20

// RankTurf orders districts by shrunk win rate
// (wins + draws/2 + k/2) / (fighters + k), then
// by fighters, then by id, and returns the winners: every district tied
// on the top score. It returns no winners when fewer than two districts
// fought or when every district tied (nobody lost the night).
func RankTurf(standings []TurfStanding) (ranked []TurfStanding, winners map[int]bool) {
	ranked = make([]TurfStanding, 0, len(standings))
	for _, st := range standings {
		if len(st.Members) > 0 {
			n := st.Weight
			if n == 0 {
				n = len(st.Members)
			}
			st.ScoreMilli = (st.Wins*1000 + st.Draws*500 + TurfShrinkFights*500) / (n + TurfShrinkFights)
			ranked = append(ranked, st)
		}
	}
	sort.Slice(ranked, func(i, j int) bool {
		a, b := ranked[i], ranked[j]
		if a.ScoreMilli != b.ScoreMilli {
			return a.ScoreMilli > b.ScoreMilli
		}
		if len(a.Members) != len(b.Members) {
			return len(a.Members) > len(b.Members)
		}
		return a.DistrictID < b.DistrictID
	})
	winners = map[int]bool{}
	if len(ranked) < 2 {
		return ranked, winners
	}
	top := ranked[0].ScoreMilli
	for _, st := range ranked {
		if st.ScoreMilli == top {
			winners[st.DistrictID] = true
		}
	}
	if len(winners) == len(ranked) {
		return ranked, map[int]bool{}
	}
	return ranked, winners
}

// Pot weights by a winning-district fighter's own result (milli): the
// district's losers still get a share, but less.
const (
	TurfWeightWin  = 1000
	TurfWeightDraw = 600
	TurfWeightLoss = 300
	// FrontLineSize is how many top-rated fighters per district form the
	// front line.
	FrontLineSize = 5
)

// SplitPotWeighted divides pot, after the house cut, by weight. The
// rounding remainder goes to the house with the cut.
func SplitPotWeighted(pot int64, weights []int64, houseCutPct int64) (shares []int64, house int64) {
	var total int64
	for _, w := range weights {
		total += w
	}
	shares = make([]int64, len(weights))
	if total <= 0 {
		return shares, 0
	}
	distributable := pot * (100 - houseCutPct) / 100
	var paid int64
	for i, w := range weights {
		shares[i] = distributable * w / total
		paid += shares[i]
	}
	return shares, pot - paid
}

// SplitPot divides pot among n winners after the house cut. The remainder
// of the integer split goes to the house with the cut.
func SplitPot(pot int64, n int, houseCutPct int64) (each, house int64) {
	if n <= 0 {
		return 0, 0
	}
	distributable := pot * (100 - houseCutPct) / 100
	each = distributable / int64(n)
	return each, pot - each*int64(n)
}

// SettleTurf settles the night's turf war once every fight is in:
// unmatched members are refunded; if a district wins, its fighters split
// the pot of every fighter's stake and the other districts' fighters lose
// theirs; otherwise everyone is refunded. Safe to re-run: every posting
// has a per-user idempotency key and results are written once.
func (s *Service) SettleTurf(ctx context.Context, night string) (map[string]any, error) {
	members, err := s.store.TurfMembers(ctx, night)
	if err != nil {
		return nil, err
	}
	if len(members) == 0 {
		return map[string]any{"members": 0}, nil
	}

	byDistrict := map[int]*TurfStanding{}
	resultOf := map[string]string{}
	var unmatched []store.TurfMember
	var pot int64
	for _, m := range members {
		// No fight, or a fight against their own district: it says
		// nothing about the turf war, so the stake is refunded.
		if m.FightRes == nil || (m.OppDistrict != nil && *m.OppDistrict == m.DistrictID) {
			unmatched = append(unmatched, m)
			continue
		}
		st := byDistrict[m.DistrictID]
		if st == nil {
			st = &TurfStanding{DistrictID: m.DistrictID}
			byDistrict[m.DistrictID] = st
		}
		st.Members = append(st.Members, m.UserID)
		w := 1
		if m.FrontLine {
			w = 2
		}
		st.Weight += w
		resultOf[m.UserID] = *m.FightRes
		switch *m.FightRes {
		case "WIN":
			st.Wins += w
		case "DRAW":
			st.Draws += w
		default:
			st.Losses += w
		}
		pot += m.Stake
	}
	standings := make([]TurfStanding, 0, len(byDistrict))
	for _, st := range byDistrict {
		standings = append(standings, *st)
	}
	ranked, winners := RankTurf(standings)

	stakeOf := map[string]int64{}
	for _, m := range members {
		stakeOf[m.UserID] = m.Stake
	}

	// Unmatched and same-district fighters never fought a rival: refund.
	for _, m := range unmatched {
		if err := s.turfPay(ctx, night, m.UserID, "turfrefund", "turf_refund", m.Stake, TurfRefunded); err != nil {
			return nil, err
		}
	}

	var winnerIDsOrdered []string
	var weights []int64
	for _, st := range ranked {
		if winners[st.DistrictID] {
			for _, uid := range st.Members {
				winnerIDsOrdered = append(winnerIDsOrdered, uid)
				switch resultOf[uid] {
				case "WIN":
					weights = append(weights, TurfWeightWin)
				case "DRAW":
					weights = append(weights, TurfWeightDraw)
				default:
					weights = append(weights, TurfWeightLoss)
				}
			}
		}
	}
	winnerCount := len(winnerIDsOrdered)
	shares, house := SplitPotWeighted(pot, weights, s.cfg.TurfHouseCutPct)
	shareOf := map[string]int64{}
	for i, uid := range winnerIDsOrdered {
		shareOf[uid] = shares[i]
	}
	// each is what a winning fighter who won their own fight receives.
	var each int64
	for i, w := range weights {
		if w == TurfWeightWin && shares[i] > each {
			each = shares[i]
		}
	}
	if winnerCount == 0 {
		pot, each, house = 0, 0, 0
	}

	results := make([]store.TurfResult, 0, len(ranked))
	for i, st := range ranked {
		won := winners[st.DistrictID]
		for _, uid := range st.Members {
			switch {
			case winnerCount == 0:
				err = s.turfPay(ctx, night, uid, "turfrefund", "turf_refund", stakeOf[uid], TurfRefunded)
			case won:
				err = s.turfPay(ctx, night, uid, "turfpay", "turf_payout", shareOf[uid], TurfWon)
			default:
				err = s.turfPay(ctx, night, uid, "", "", 0, TurfLost)
			}
			if err != nil {
				return nil, err
			}
		}
		r := store.TurfResult{
			DistrictID: st.DistrictID, Fighters: len(st.Members), Wins: st.Wins, Draws: st.Draws,
			Losses: st.Losses, ScoreMilli: st.ScoreMilli, Rank: i + 1, Won: won, Pot: pot,
		}
		if won {
			r.PayoutEach = each
		}
		results = append(results, r)
	}
	if house > 0 {
		if err := s.turfHouse(ctx, night, house); err != nil {
			return nil, err
		}
	}
	if err := s.store.InsertTurfResults(ctx, night, results); err != nil {
		return nil, err
	}
	winnerIDs := []int{}
	for id := range winners {
		winnerIDs = append(winnerIDs, id)
	}
	sort.Ints(winnerIDs)
	return map[string]any{
		"members": len(members), "unmatched": len(unmatched), "pot": pot,
		"winners": winnerIDs, "payoutEach": each, "house": house,
	}, nil
}

// turfPay moves amount from escrow to the player (when > 0) and records
// the outcome, in one transaction keyed {prefix}:{night}:{user_id}.
func (s *Service) turfPay(ctx context.Context, night, userID, prefix, reason string, amount int64, outcome string) error {
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	if amount > 0 {
		acct, err := s.ledger.EnsureUserAccount(ctx, tx, userID, ledger.CurrencyCash)
		if err != nil {
			return err
		}
		if _, err := s.ledger.Post(ctx, tx, prefix+":"+night+":"+userID, reason,
			map[string]any{"user_id": userID, "night": night, "amount": amount},
			[]ledger.Entry{
				{AccountID: acct, Amount: amount},
				{AccountID: ledger.SystemEscrowCashID, Amount: -amount},
			},
		); err != nil {
			return err
		}
	}
	payout := amount
	if outcome == TurfLost {
		payout = 0
	}
	if err := s.store.SetTurfOutcome(ctx, tx, night, userID, outcome, payout); err != nil {
		return err
	}
	if err := s.notifyTurfOnce(ctx, tx, night, userID, outcome, payout); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// turfHouse moves the house cut (and split remainder) from escrow to the
// house sink. Exactly-once via turfhouse:{night}.
func (s *Service) turfHouse(ctx context.Context, night string, amount int64) error {
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	if _, err := s.ledger.Post(ctx, tx, "turfhouse:"+night, "turf_house_cut",
		map[string]any{"night": night, "amount": amount},
		[]ledger.Entry{
			{AccountID: ledger.SystemSinkCashID, Amount: amount},
			{AccountID: ledger.SystemEscrowCashID, Amount: -amount},
		},
	); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// notifyTurfOnce tells the player how their district did, once per night.
func (s *Service) notifyTurfOnce(ctx context.Context, tx pgx.Tx, night, userID, outcome string, payout int64) error {
	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM notifications
		WHERE user_id = $1 AND kind = 'turf_result' AND payload->>'night' = $2)`, userID, night).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return nil
	}
	return social.Notify(ctx, tx, userID, social.KindTurfResult, map[string]any{
		"night": night, "outcome": outcome, "payout": payout})
}
