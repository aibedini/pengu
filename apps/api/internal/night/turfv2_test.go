package night_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"pengu/internal/ledger"
	"pengu/internal/night"
	"pengu/internal/store"
)

func TestSplitPotWeighted(t *testing.T) {
	// Front-line winner (2000) takes twice a plain winner (1000); the
	// rounding remainder goes to the house.
	shares, house := night.SplitPotWeighted(1000, []int64{2000, 1000, 1000}, 10)
	if shares[0] != 450 || shares[1] != 225 || shares[2] != 225 || house != 100 {
		t.Fatalf("shares=%v house=%d", shares, house)
	}
	if s, h := night.SplitPotWeighted(100, nil, 0); len(s) != 0 || h != 0 {
		t.Fatalf("empty: %v %d", s, h)
	}
}

func TestFrontLineCountsDouble(t *testing.T) {
	plain, _ := night.RankTurf([]night.TurfStanding{
		{DistrictID: 1, Members: make([]string, 10), Wins: 5, Losses: 5},
		{DistrictID: 2, Members: make([]string, 10), Wins: 5, Losses: 5},
	})
	if plain[0].ScoreMilli != plain[1].ScoreMilli {
		t.Fatalf("equal districts should tie: %+v", plain)
	}
	// Same record, but district 2's five wins came from its front line
	// (each counts twice: 10 weighted wins over 15 weighted fights).
	ranked, _ := night.RankTurf([]night.TurfStanding{
		{DistrictID: 1, Members: make([]string, 10), Wins: 5, Losses: 5},
		{DistrictID: 2, Members: make([]string, 10), Wins: 10, Losses: 5, Weight: 15},
	})
	if ranked[0].DistrictID != 2 {
		t.Fatalf("front-line wins should rank district 2 first: %+v", ranked)
	}
}

func TestRevengeRematchIsPairedNextNight(t *testing.T) {
	st := testStore(t)
	lg := ledger.New(st.Pool())
	svc := night.New(testConfig(), st, lg)
	ctx := context.Background()
	a := provisionUser(t, st, lg, "rev-a", 1000)
	b := provisionUser(t, st, lg, "rev-b", 1000)

	night1 := time.Date(2026, 8, 22, 0, 0, 0, 0, time.UTC)
	if _, _, err := svc.LockPhase(ctx, night1); err != nil {
		t.Fatal(err)
	}
	if err := svc.RunNight(ctx, night1); err != nil {
		t.Fatal(err)
	}
	var fightID, loser, winner string
	err := st.Pool().QueryRow(ctx, `
		SELECT f.id::text, l.user_id::text, w.user_id::text FROM fights f
		  JOIN fight_players l ON l.fight_id = f.id AND l.result = 'LOSS'
		  JOIN fight_players w ON w.fight_id = f.id AND w.result = 'WIN'
		 WHERE f.night = '2026-08-22'`).Scan(&fightID, &loser, &winner)
	if err != nil {
		t.Skipf("night 1 had no winner (draw): %v", err)
	}

	if _, err := st.CreateRivalry(ctx, winner, fightID); !errors.Is(err, store.ErrRivalryNotAllowed) {
		t.Fatalf("winner must not ask for revenge: %v", err)
	}
	rv, err := st.CreateRivalry(ctx, loser, fightID)
	if err != nil || rv.Status != "PENDING" || rv.TargetID != winner {
		t.Fatalf("create: %+v %v", rv, err)
	}
	if _, err := st.RespondRivalry(ctx, rv.ID, loser, true); err == nil {
		t.Fatal("only the target may accept")
	}
	if rv, err = st.RespondRivalry(ctx, rv.ID, winner, true); err != nil || rv.Status != "ACCEPTED" {
		t.Fatalf("accept: %+v %v", rv, err)
	}

	// Without the rematch these two would be kept apart (recent opponents).
	night2 := time.Date(2026, 8, 23, 0, 0, 0, 0, time.UTC)
	if _, _, err := svc.LockPhase(ctx, night2); err != nil {
		t.Fatal(err)
	}
	pairs, _, err := svc.PairNight(ctx, night2)
	if err != nil || pairs != 1 {
		t.Fatalf("pair: %d %v", pairs, err)
	}
	if opp, err := st.OpponentOf(ctx, "2026-08-23", a); err != nil || opp != b {
		t.Fatalf("rematch not paired: %s %v", opp, err)
	}
	list, err := st.ListRivalries(ctx, loser)
	if err != nil || len(list) != 1 || list[0].Status != "USED" || list[0].Night == nil || *list[0].Night != "2026-08-23" {
		t.Fatalf("rivalry after pairing: %+v %v", list, err)
	}
	// One revenge per pair in 14 nights.
	if _, err := st.CreateRivalry(ctx, loser, fightID); !errors.Is(err, store.ErrRivalryTooSoon) {
		t.Fatalf("second revenge should be too soon: %v", err)
	}
}
