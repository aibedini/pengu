package night_test

import (
	"context"
	"testing"
	"time"

	"pengu/internal/hideout"
	"pengu/internal/ledger"
	"pengu/internal/night"
)

func TestRankTurf(t *testing.T) {
	ranked, winners := night.RankTurf([]night.TurfStanding{
		{DistrictID: 1, Members: []string{"a", "b"}, Wins: 1, Losses: 1},
		{DistrictID: 2, Members: []string{"c", "d"}, Wins: 2},
		{DistrictID: 3, Members: nil},
	})
	if len(ranked) != 2 || ranked[0].DistrictID != 2 || ranked[0].ScoreMilli != 545 || ranked[1].ScoreMilli != 500 {
		t.Fatalf("ranked = %+v", ranked)
	}
	if !winners[2] || winners[1] || len(winners) != 1 {
		t.Fatalf("winners = %v", winners)
	}
	// Everyone tied: nobody lost the night, no winners.
	if _, w := night.RankTurf([]night.TurfStanding{
		{DistrictID: 1, Members: []string{"a"}, Wins: 1},
		{DistrictID: 2, Members: []string{"b"}, Wins: 1},
	}); len(w) != 0 {
		t.Fatalf("all tied should have no winners, got %v", w)
	}
	// Shrinking: 2 lucky wins do not beat 40 fighters winning 70%.
	ranked, _ = night.RankTurf([]night.TurfStanding{
		{DistrictID: 1, Members: make([]string, 2), Wins: 2},
		{DistrictID: 2, Members: make([]string, 40), Wins: 28, Losses: 12},
	})
	if ranked[0].DistrictID != 2 {
		t.Fatalf("big solid district should rank first: %+v", ranked)
	}
	// A single district can't win a war on its own.
	if _, w := night.RankTurf([]night.TurfStanding{{DistrictID: 1, Members: []string{"a"}, Wins: 1}}); len(w) != 0 {
		t.Fatalf("lone district should not win, got %v", w)
	}
}

func TestSplitPot(t *testing.T) {
	if each, house := night.SplitPot(100, 3, 0); each != 33 || house != 1 {
		t.Fatalf("each=%d house=%d", each, house)
	}
	if each, house := night.SplitPot(100, 2, 10); each != 45 || house != 10 {
		t.Fatalf("each=%d house=%d", each, house)
	}
}

func TestTurfWarSettlesThroughLedger(t *testing.T) {
	st := testStore(t)
	lg := ledger.New(st.Pool())
	cfg := testConfig()
	cfg.TurfStakeCoins = 20
	svc := night.New(cfg, st, lg)
	hs := hideout.New(st.Pool())
	ctx := context.Background()
	nightDate := time.Date(2026, 8, 12, 0, 0, 0, 0, time.UTC)
	nightStr := "2026-08-12"

	users := make([]string, 4)
	for i, name := range []string{"turf-a", "turf-b", "turf-c", "turf-d"} {
		users[i] = provisionUser(t, st, lg, name, 1000)
		if _, err := hs.Get(ctx, users[i]); err != nil {
			t.Fatalf("hideout: %v", err)
		}
		district := 1 + i/2 // a,b -> 1; c,d -> 2
		if _, err := st.ExecForTest(ctx, `UPDATE hideouts SET district_id = $2 WHERE user_id = $1`, users[i], district); err != nil {
			t.Fatal(err)
		}
	}

	if locked, _, err := svc.LockPhase(ctx, nightDate); err != nil || locked != 4 {
		t.Fatalf("lock: %d %v", locked, err)
	}
	if esc, _ := lg.EscrowBalance(ctx); esc != 4*(100+20) {
		t.Fatalf("escrow after lock = %d, want %d", esc, 4*120)
	}
	// Moving district after lock must not change tonight's team.
	if _, err := st.ExecForTest(ctx, `UPDATE hideouts SET district_id = 3 WHERE user_id = $1`, users[0]); err != nil {
		t.Fatal(err)
	}

	if err := svc.RunNight(ctx, nightDate); err != nil {
		t.Fatalf("RunNight: %v", err)
	}
	if esc, _ := lg.EscrowBalance(ctx); esc != 0 {
		t.Fatalf("escrow after night = %d, want 0", esc)
	}
	var total int64
	for _, u := range users {
		total += cashOf(t, lg, u)
	}
	if total != 4000 {
		t.Fatalf("cash not conserved: %d", total)
	}

	// Both fights are cross-district, every member has an outcome, and
	// each member's net turf result matches it.
	var sameTeamFights int
	if err := st.Pool().QueryRow(ctx, `
		SELECT count(*) FROM fights f
		  JOIN fight_players a ON a.fight_id = f.id AND a.side = 'PLAYER'
		  JOIN fight_players b ON b.fight_id = f.id AND b.side = 'OPPONENT'
		  JOIN turf_members ta ON ta.night = f.night AND ta.user_id = a.user_id
		  JOIN turf_members tb ON tb.night = f.night AND tb.user_id = b.user_id
		 WHERE f.night = $1 AND ta.district_id = tb.district_id`, nightStr).Scan(&sameTeamFights); err != nil {
		t.Fatal(err)
	}
	if sameTeamFights != 0 {
		t.Fatalf("%d fights paired teammates", sameTeamFights)
	}
	rows, err := st.Pool().Query(ctx, `SELECT user_id, district_id, outcome, payout FROM turf_members WHERE night = $1`, nightStr)
	if err != nil {
		t.Fatal(err)
	}
	outcomes := map[string]string{}
	for rows.Next() {
		var uid, outcome string
		var district int
		var payout int64
		if err := rows.Scan(&uid, &district, &outcome, &payout); err != nil {
			t.Fatal(err)
		}
		if district != 1 && district != 2 {
			t.Fatalf("team changed after lock: %s -> %d", uid, district)
		}
		outcomes[uid] = outcome
		switch outcome {
		case night.TurfWon:
			if payout != 40 {
				t.Fatalf("winner payout = %d, want 40 (pot 80 / 2)", payout)
			}
		case night.TurfLost, night.TurfRefunded:
		default:
			t.Fatalf("unexpected outcome %q", outcome)
		}
	}
	rows.Close()
	if len(outcomes) != 4 {
		t.Fatalf("outcomes = %v", outcomes)
	}
	var results int
	if err := st.Pool().QueryRow(ctx, `SELECT count(*) FROM turf_results WHERE night = $1`, nightStr).Scan(&results); err != nil {
		t.Fatal(err)
	}
	if results != 2 {
		t.Fatalf("turf_results rows = %d, want 2", results)
	}

	// Re-settling is a no-op.
	before := map[string]int64{}
	for _, u := range users {
		before[u] = cashOf(t, lg, u)
	}
	if _, err := svc.SettleTurf(ctx, nightStr); err != nil {
		t.Fatalf("re-settle: %v", err)
	}
	for _, u := range users {
		if cashOf(t, lg, u) != before[u] {
			t.Fatalf("re-settle moved money for %s", u)
		}
	}
}
