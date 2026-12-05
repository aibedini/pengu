package night_test

import (
	"context"
	"testing"
	"time"

	"pengu/internal/fight"
	"pengu/internal/ledger"
	"pengu/internal/night"
)

// The planning night: pairs fixed at the planning hour are the ones that
// fight, builds saved before the build lock are used, and changes after
// the freeze are ignored.
func TestPlanningNightUsesFixedPairsAndFrozenBuilds(t *testing.T) {
	st := testStore(t)
	lg := ledger.New(st.Pool())
	svc := night.New(testConfig(), st, lg)
	ctx := context.Background()
	nightDate := time.Date(2026, 8, 20, 0, 0, 0, 0, time.UTC)
	nightStr := "2026-08-20"

	users := []string{
		provisionUser(t, st, lg, "plan-a", 1000),
		provisionUser(t, st, lg, "plan-b", 1000),
		provisionUser(t, st, lg, "plan-c", 1000),
		provisionUser(t, st, lg, "plan-d", 1000),
	}
	if _, _, err := svc.LockPhase(ctx, nightDate); err != nil {
		t.Fatal(err)
	}
	pairs, unmatched, err := svc.PairNight(ctx, nightDate)
	if err != nil || pairs != 2 || unmatched != 0 {
		t.Fatalf("pair: %d %d %v", pairs, unmatched, err)
	}
	// Re-running pairing is a no-op.
	if p, _, err := svc.PairNight(ctx, nightDate); err != nil || p != 0 {
		t.Fatalf("re-pair: %d %v", p, err)
	}
	fixed, err := st.NightPairs(ctx, nightStr)
	if err != nil || len(fixed) != 2 {
		t.Fatalf("pairs stored: %v %v", fixed, err)
	}
	opp, err := st.OpponentOf(ctx, nightStr, fixed[0].UserA)
	if err != nil || opp != fixed[0].UserB {
		t.Fatalf("opponent of: %s %v", opp, err)
	}

	// Player 0 saves a build during planning, then the build lock freezes it.
	planned := fight.DefaultBuild(users[0])
	planned.Power, planned.Guard, planned.Speed, planned.Tactics = 18, 4, 9, 9
	planned.Plan = [3]fight.Card{fight.CardRush, fight.CardRush, fight.CardRush}
	if err := st.SaveFightBuild(ctx, planned); err != nil {
		t.Fatal(err)
	}
	if n, err := svc.FreezeBuilds(ctx, nightDate); err != nil || n != 4 {
		t.Fatalf("freeze: %d %v", n, err)
	}
	// A change after the freeze must not count.
	late := planned
	late.Power, late.Guard = 4, 18 // still 40 with speed 9, tactics 9
	if err := st.SaveFightBuild(ctx, late); err != nil {
		t.Fatal(err)
	}

	if err := svc.RunNight(ctx, nightDate); err != nil {
		t.Fatalf("run: %v", err)
	}
	rows, err := st.Pool().Query(ctx, `
		SELECT (SELECT user_id::text FROM fight_players WHERE fight_id = f.id AND side = 'PLAYER'),
		       (SELECT user_id::text FROM fight_players WHERE fight_id = f.id AND side = 'OPPONENT'),
		       f.inputs
		  FROM fights f WHERE f.night = $1`, nightStr)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	want := map[string]string{}
	for _, p := range fixed {
		want[p.UserA], want[p.UserB] = p.UserB, p.UserA
	}
	n := 0
	for rows.Next() {
		var a, b string
		var inputs map[string]map[string]any
		if err := rows.Scan(&a, &b, &inputs); err != nil {
			t.Fatal(err)
		}
		if want[a] != b {
			t.Fatalf("fight %s vs %s is not a fixed pair", a, b)
		}
		for side, uid := range map[string]string{"player": a, "opponent": b} {
			if uid == users[0] && inputs[side]["power"].(float64) != 18 {
				t.Fatalf("frozen build not used: %v", inputs[side])
			}
		}
		n++
	}
	if n != 2 {
		t.Fatalf("fights: %d", n)
	}
}

// New fighters' first nights are practice: no stake moves, they only meet
// each other, and the loser still gets fish.
func TestPracticeNightHasNoStake(t *testing.T) {
	st := testStore(t)
	lg := ledger.New(st.Pool())
	cfg := testConfig()
	cfg.PracticeNights = 3
	svc := night.New(cfg, st, lg)
	ctx := context.Background()
	nightDate := time.Date(2026, 8, 21, 0, 0, 0, 0, time.UTC)

	a := provisionUser(t, st, lg, "new-a", 1000)
	b := provisionUser(t, st, lg, "new-b", 10) // practice needs no stake (100)
	if locked, _, err := svc.LockPhase(ctx, nightDate); err != nil || locked != 2 {
		t.Fatalf("lock: %d %v", locked, err)
	}
	if esc, _ := lg.EscrowBalance(ctx); esc != 0 {
		t.Fatalf("practice escrowed %d", esc)
	}
	if err := svc.RunNight(ctx, nightDate); err != nil {
		t.Fatalf("run: %v", err)
	}
	if cashOf(t, lg, a) != 1000 || cashOf(t, lg, b) != 10 {
		t.Fatalf("practice moved coins: %d %d", cashOf(t, lg, a), cashOf(t, lg, b))
	}
	var fights int
	if err := st.Pool().QueryRow(ctx, `SELECT count(*) FROM fights WHERE night = '2026-08-21' AND settled_at IS NOT NULL`).Scan(&fights); err != nil || fights != 1 {
		t.Fatalf("practice fight not settled: %d %v", fights, err)
	}
	// Rated now: the hidden rating moved and RD shrank.
	for _, u := range []string{a, b} {
		var rd float64
		if err := st.Pool().QueryRow(ctx, `SELECT rd FROM ratings WHERE user_id = $1`, u).Scan(&rd); err != nil || rd >= 350 {
			t.Fatalf("rating not updated for %s: %v %v", u, rd, err)
		}
	}
}
