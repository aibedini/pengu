package night_test

import (
	"context"
	"testing"
	"time"

	"pengu/internal/integrity"
	"pengu/internal/ledger"
	"pengu/internal/night"
)

func TestLinkedAccountsNeverFight(t *testing.T) {
	st := testStore(t)
	lg := ledger.New(st.Pool())
	svc := night.New(testConfig(), st, lg)
	ctx := context.Background()
	a := provisionUser(t, st, lg, "link-a", 1000)
	b := provisionUser(t, st, lg, "link-b", 1000)
	if _, err := st.ExecForTest(ctx, `INSERT INTO referrals (referrer_user_id, referred_user_id) VALUES ($1, $2)`, a, b); err != nil {
		t.Fatal(err)
	}
	nightDate := time.Date(2026, 8, 25, 0, 0, 0, 0, time.UTC)
	if _, _, err := svc.LockPhase(ctx, nightDate); err != nil {
		t.Fatal(err)
	}
	pairs, unmatched, err := svc.PairNight(ctx, nightDate)
	if err != nil || pairs != 0 || unmatched != 2 {
		t.Fatalf("linked accounts were paired: %d %d %v", pairs, unmatched, err)
	}
	if same, err := st.SameCluster(ctx, a, b); err != nil || !same {
		t.Fatalf("cluster: %v %v", same, err)
	}
}

func TestTankWatchFlagsAfterNight(t *testing.T) {
	st := testStore(t)
	ctx := context.Background()
	lg := ledger.New(st.Pool())
	a := provisionUser(t, st, lg, "tank-a", 1000)
	b := provisionUser(t, st, lg, "tank-b", 1000)
	n, err := st.InsertRiskFlags(ctx, "2026-08-26", []integrity.Flag{
		{UserID: a, OtherID: b, Kind: integrity.FlagRepeatLoss, Detail: map[string]any{"losses": 2}},
		{UserID: a, Kind: integrity.FlagLossStreak, Detail: map[string]any{"streak": 6}},
	})
	if err != nil || n != 2 {
		t.Fatalf("insert: %d %v", n, err)
	}
	// Idempotent per user, kind and night.
	if n, err := st.InsertRiskFlags(ctx, "2026-08-26", []integrity.Flag{{UserID: a, Kind: integrity.FlagLossStreak}}); err != nil || n != 0 {
		t.Fatalf("re-insert: %d %v", n, err)
	}
	flags, err := st.ListRiskFlags(ctx, true, 10)
	if err != nil || len(flags) != 2 || flags[0].Username != "tank-a" {
		t.Fatalf("list: %+v %v", flags, err)
	}
}
