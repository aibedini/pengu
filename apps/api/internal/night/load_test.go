package night_test

import (
	"context"
	"fmt"
	"os"
	"strconv"
	"testing"
	"time"

	"pengu/internal/hideout"
	"pengu/internal/ledger"
	"pengu/internal/night"
)

// TestNightLoad runs a whole night (lock, pairing, build freeze, fights,
// turf war) for many fighters spread over the four districts and checks
// the money adds up. PENGU_LOAD_PLAYERS sets the size (default 120);
// skipped with -short.
func TestNightLoad(t *testing.T) {
	if testing.Short() {
		t.Skip("load test")
	}
	n := 120
	if v, err := strconv.Atoi(os.Getenv("PENGU_LOAD_PLAYERS")); err == nil && v > 1 {
		n = v
	}
	st := testStore(t)
	lg := ledger.New(st.Pool())
	cfg := testConfig()
	cfg.TurfStakeCoins = 20
	cfg.NightWorkers = 8
	if v, err := strconv.Atoi(os.Getenv("PENGU_LOAD_WORKERS")); err == nil && v > 0 {
		cfg.NightWorkers = v
	}
	svc := night.New(cfg, st, lg)
	hs := hideout.New(st.Pool())
	ctx := context.Background()
	nightDate := time.Date(2026, 9, 1, 0, 0, 0, 0, time.UTC)

	users := make([]string, n)
	for i := range users {
		users[i] = provisionUser(t, st, lg, fmt.Sprintf("load-%04d", i), 1000)
		if _, err := hs.Get(ctx, users[i]); err != nil {
			t.Fatal(err)
		}
		if _, err := st.ExecForTest(ctx, `UPDATE hideouts SET district_id = $2 WHERE user_id = $1`, users[i], 1+i%4); err != nil {
			t.Fatal(err)
		}
	}
	start := time.Now()
	if _, _, err := svc.LockPhase(ctx, nightDate); err != nil {
		t.Fatal(err)
	}
	pairs, _, err := svc.PairNight(ctx, nightDate)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.FreezeBuilds(ctx, nightDate); err != nil {
		t.Fatal(err)
	}
	prep := time.Since(start)
	start = time.Now()
	if err := svc.RunNight(ctx, nightDate); err != nil {
		t.Fatal(err)
	}
	run := time.Since(start)
	t.Logf("%d workers (pool %d), %d fighters, %d pairs: lock+pair+freeze %v, night run %v (%.1f ms/fight)",
		cfg.NightWorkers, st.Pool().Config().MaxConns, n, pairs, prep, run, float64(run.Milliseconds())/float64(max(pairs, 1)))

	var fights int
	if err := st.Pool().QueryRow(ctx, `SELECT count(*) FROM fights WHERE night = '2026-09-01'`).Scan(&fights); err != nil {
		t.Fatal(err)
	}
	if fights != pairs || pairs < n/2-4 {
		t.Fatalf("fights %d, pairs %d of %d fighters", fights, pairs, n)
	}
	// Money is conserved: every user's cash plus the house and the system
	// source sum to zero (double-entry).
	var total int64
	if err := st.Pool().QueryRow(ctx, `SELECT COALESCE(sum(amount), 0) FROM ledger_entries`).Scan(&total); err != nil {
		t.Fatal(err)
	}
	if total != 0 {
		t.Fatalf("ledger does not balance: %d", total)
	}
}
