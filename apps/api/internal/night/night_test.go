package night_test

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"pengu/internal/config"
	"pengu/internal/fight"
	"pengu/internal/ledger"
	"pengu/internal/night"
	"pengu/internal/store"
)

// Full night-cycle tests; gated on PENGU_TEST_DATABASE_URL like the other
// integration suites, isolated in their own schema.
func testStore(t *testing.T) *store.Store {
	t.Helper()
	url := os.Getenv("PENGU_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("PENGU_TEST_DATABASE_URL not set; skipping integration test")
	}
	ctx := context.Background()
	st, err := store.New(ctx, url+"&search_path=pengu_test_night%2Cpublic")
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(st.Close)

	if _, err := st.ExecForTest(ctx,
		`CREATE EXTENSION IF NOT EXISTS pgcrypto SCHEMA public;
		 CREATE EXTENSION IF NOT EXISTS citext SCHEMA public;`); err != nil {
		t.Fatalf("extensions: %v", err)
	}
	if _, err := st.ExecForTest(ctx, `DROP SCHEMA IF EXISTS pengu_test_night CASCADE; CREATE SCHEMA pengu_test_night;`); err != nil {
		t.Fatalf("reset schema: %v", err)
	}
	_, thisFile, _, _ := runtime.Caller(0)
	ups, err := filepath.Glob(filepath.Join(filepath.Dir(thisFile), "..", "..", "..", "..", "migrations", "*.up.sql"))
	if err != nil || len(ups) == 0 {
		t.Fatalf("find migrations: %v", err)
	}
	for _, m := range ups {
		sql, err := os.ReadFile(m)
		if err != nil {
			t.Fatalf("read %s: %v", m, err)
		}
		if _, err := st.ExecForTest(ctx, string(sql)); err != nil {
			t.Fatalf("apply %s: %v", m, err)
		}
	}
	return st
}

func testConfig() config.Config {
	return config.Config{
		GameTimezone:           "UTC",
		LoadoutLockTime:        "23:55",
		FightTime:              "00:00",
		FightStakeCoins:        100,
		FightWinnerPayout:      150,
		FightLoserPayout:       50,
		FightDrawPayout:        100,
		ActivationCashCoins:    1000,
		ActivationVoucherCoins: 500,
	}
}

// provisionUser creates an ACTIVE player funded with `cash` coins.
func provisionUser(t *testing.T, st *store.Store, lg *ledger.Service, username string, cash int64) string {
	t.Helper()
	ctx := context.Background()
	u, _, err := st.CreateUserWithAdmission(ctx, username, "$argon2id$fake", 1000, 48*time.Hour, "")
	if err != nil {
		t.Fatalf("create user %s: %v", username, err)
	}
	if _, err := st.ExecForTest(ctx,
		`UPDATE admissions SET status = 'ACTIVE', activated_at = now() WHERE user_id = $1`, u.ID); err != nil {
		t.Fatalf("activate %s: %v", username, err)
	}
	tx, err := st.BeginTx(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	acct, err := lg.EnsureUserAccount(ctx, tx, u.ID, ledger.CurrencyCash)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := lg.Post(ctx, tx, "test:mint:"+u.ID, "test_mint", nil, []ledger.Entry{
		{AccountID: acct, Amount: cash},
		{AccountID: ledger.SystemSourceCashID, Amount: -cash},
	}); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	return u.ID
}

func cashOf(t *testing.T, lg *ledger.Service, userID string) int64 {
	t.Helper()
	bal, err := lg.Balances(context.Background(), userID)
	if err != nil {
		t.Fatal(err)
	}
	return bal.CashCoins
}

func TestFullNightCycle(t *testing.T) {
	st := testStore(t)
	lg := ledger.New(st.Pool())
	svc := night.New(testConfig(), st, lg)
	ctx := context.Background()
	nightDate := time.Date(2026, 8, 10, 0, 0, 0, 0, time.UTC)
	nightStr := "2026-08-10"

	users := make([]string, 4)
	for i, name := range []string{"night-a", "night-b", "night-c", "night-d"} {
		users[i] = provisionUser(t, st, lg, name, 1000)
	}

	// --- lock phase: 4 stakes escrowed ---
	locked, skipped, err := svc.LockPhase(ctx, nightDate)
	if err != nil {
		t.Fatalf("LockPhase: %v", err)
	}
	if locked != 4 || skipped != 0 {
		t.Fatalf("lock: locked=%d skipped=%d", locked, skipped)
	}
	esc, err := lg.EscrowBalance(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if esc != 400 {
		t.Fatalf("escrow after lock: %d, want 400", esc)
	}
	for _, u := range users {
		bal, _ := lg.Balances(ctx, u)
		if bal.CashCoins != 900 || bal.ReservedCashCoins != 100 {
			t.Fatalf("user %s after lock: %+v", u, bal)
		}
	}

	// --- lock is idempotent: re-run does not double-stake ---
	if _, _, err := svc.LockPhase(ctx, nightDate); err != nil {
		t.Fatalf("LockPhase re-run: %v", err)
	}
	if esc, _ := lg.EscrowBalance(ctx); esc != 400 {
		t.Fatalf("escrow after re-lock: %d, want 400", esc)
	}

	// --- night run: matchmake, simulate, settle ---
	if err := svc.RunNight(ctx, nightDate); err != nil {
		t.Fatalf("RunNight: %v", err)
	}

	// escrow fully drained (2 fights x 200 paid out)
	if esc, _ := lg.EscrowBalance(ctx); esc != 0 {
		t.Fatalf("escrow after settle: %d, want 0", esc)
	}
	// money conserved: total cash across the 4 users unchanged (4000)
	total := int64(0)
	for _, u := range users {
		total += cashOf(t, lg, u)
	}
	if total != 4000 {
		t.Fatalf("cash not conserved: %d, want 4000", total)
	}

	// 2 fights, all settled with events and results
	var fightCount, eventCount int
	if err := st.Pool().QueryRow(ctx, `SELECT count(*) FROM fights WHERE night = $1 AND settled_at IS NOT NULL`, nightStr).Scan(&fightCount); err != nil {
		t.Fatal(err)
	}
	if fightCount != 2 {
		t.Fatalf("settled fights: %d, want 2", fightCount)
	}
	if err := st.Pool().QueryRow(ctx,
		`SELECT COALESCE(SUM((SELECT count(*) FROM fight_events fe WHERE fe.fight_id = f.id)),0)::int FROM fights f WHERE f.night = $1`,
		nightStr).Scan(&eventCount); err != nil {
		t.Fatal(err)
	}
	if eventCount == 0 {
		t.Fatal("no fight events stored")
	}

	// Commit-reveal: the secret is public after the run and every stored
	// seed is hash(secret, fight, both players); inputs are stored.
	ns, err := st.GetNightSecret(ctx, nightStr)
	if err != nil || !ns.Revealed || fight.SecretHash(ns.Secret) != ns.SecretHash {
		t.Fatalf("night secret: %+v %v", ns, err)
	}
	rows, err := st.Pool().Query(ctx, `
		SELECT f.id::text, f.seed, f.inputs IS NOT NULL,
		       (SELECT user_id::text FROM fight_players WHERE fight_id = f.id AND side = 'PLAYER'),
		       (SELECT user_id::text FROM fight_players WHERE fight_id = f.id AND side = 'OPPONENT')
		  FROM fights f WHERE f.night = $1`, nightStr)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var id, ua, ub string
		var seed int64
		var hasInputs bool
		if err := rows.Scan(&id, &seed, &hasInputs, &ua, &ub); err != nil {
			t.Fatal(err)
		}
		if !hasInputs || fight.Seed(ns.Secret, id, ua, ub) != seed {
			t.Fatalf("fight %s: seed or inputs do not verify", id)
		}
	}
	rows.Close()

	// per-player outcomes: winner +50 net, loser -50 (or draw 0)
	var sumDelta int64
	if err := st.Pool().QueryRow(ctx,
		`SELECT COALESCE(SUM(coins_delta),0) FROM fight_players fp JOIN fights f ON f.id = fp.fight_id WHERE f.night = $1`,
		nightStr).Scan(&sumDelta); err != nil {
		t.Fatal(err)
	}
	if sumDelta != 0 {
		t.Fatalf("coins deltas should net to zero, got %d", sumDelta)
	}

	// ratings moved
	var ratingRows int
	if err := st.Pool().QueryRow(ctx, `SELECT count(*) FROM ratings`).Scan(&ratingRows); err != nil {
		t.Fatal(err)
	}
	if ratingRows != 4 {
		t.Fatalf("ratings rows: %d, want 4", ratingRows)
	}

	// night marked complete + audit logged
	run, err := st.GetNightRun(ctx, nightStr)
	if err != nil || run.CompletedAt == nil {
		t.Fatalf("night run not completed: %+v %v", run, err)
	}
	var audits int
	if err := st.Pool().QueryRow(ctx, `SELECT count(*) FROM audit_logs WHERE action = 'night_run' AND target_id = $1`, nightStr).Scan(&audits); err != nil {
		t.Fatal(err)
	}
	if audits != 1 {
		t.Fatalf("audit rows: %d, want 1", audits)
	}

	// reserved released after settlement
	for _, u := range users {
		bal, _ := lg.Balances(ctx, u)
		if bal.ReservedCashCoins != 0 {
			t.Fatalf("user %s still has reserved %d after settle", u, bal.ReservedCashCoins)
		}
	}

	// --- re-run is exactly-once: wipe the run row, run again, nothing changes ---
	balancesBefore := map[string]int64{}
	for _, u := range users {
		balancesBefore[u] = cashOf(t, lg, u)
	}
	if _, err := st.ExecForTest(ctx, `DELETE FROM night_runs WHERE night = $1`, nightStr); err != nil {
		t.Fatal(err)
	}
	if err := svc.RunNight(ctx, nightDate); err != nil {
		t.Fatalf("RunNight re-run: %v", err)
	}
	for _, u := range users {
		if got := cashOf(t, lg, u); got != balancesBefore[u] {
			t.Fatalf("re-run changed balance for %s: %d -> %d", u, balancesBefore[u], got)
		}
	}
	if err := st.Pool().QueryRow(ctx, `SELECT count(*) FROM fights WHERE night = $1`, nightStr).Scan(&fightCount); err != nil {
		t.Fatal(err)
	}
	if fightCount != 2 {
		t.Fatalf("re-run created new fights: %d, want 2", fightCount)
	}
}

func TestNightCycleMismatchAndOddPool(t *testing.T) {
	st := testStore(t)
	lg := ledger.New(st.Pool())
	svc := night.New(testConfig(), st, lg)
	ctx := context.Background()
	nightDate := time.Date(2026, 8, 11, 0, 0, 0, 0, time.UTC)
	nightStr := "2026-08-11"

	// 3 players: a, b fight; c is far above their level -> rejected.
	// (v2 builds share one stat budget, so combat rating no longer splits pairs.)
	a := provisionUser(t, st, lg, "odd-a", 1000)
	b := provisionUser(t, st, lg, "odd-b", 1000)
	c := provisionUser(t, st, lg, "odd-c", 1000)
	if _, err := st.ExecForTest(ctx, `UPDATE player_stats SET level = 10 WHERE user_id = $1`, c); err != nil {
		t.Fatal(err)
	}
	// d cannot cover the stake -> skipped at lock, never refunded.
	d := provisionUser(t, st, lg, "odd-d", 50)

	locked, skipped, err := svc.LockPhase(ctx, nightDate)
	if err != nil {
		t.Fatalf("LockPhase: %v", err)
	}
	if locked != 3 || skipped != 1 {
		t.Fatalf("lock: locked=%d skipped=%d, want 3/1", locked, skipped)
	}
	if got := cashOf(t, lg, d); got != 50 {
		t.Fatalf("broke player balance changed: %d", got)
	}

	if err := svc.RunNight(ctx, nightDate); err != nil {
		t.Fatalf("RunNight: %v", err)
	}

	// exactly 1 fight (a vs b); c refunded in full.
	var fights int
	if err := st.Pool().QueryRow(ctx, `SELECT count(*) FROM fights WHERE night = $1`, nightStr).Scan(&fights); err != nil {
		t.Fatal(err)
	}
	if fights != 1 {
		t.Fatalf("fights: %d, want 1", fights)
	}
	if got := cashOf(t, lg, c); got != 1000 {
		t.Fatalf("unmatched player not refunded: %d, want 1000", got)
	}
	if esc, _ := lg.EscrowBalance(ctx); esc != 0 {
		t.Fatalf("escrow not drained: %d", esc)
	}
	// a+b: 2000 total before, payouts conserve.
	if got := cashOf(t, lg, a) + cashOf(t, lg, b); got != 2000 {
		t.Fatalf("fighter pool not conserved: %d, want 2000", got)
	}

	// snapshots exist for all three locked players
	var snaps int
	if err := st.Pool().QueryRow(ctx, `SELECT count(*) FROM matchmaking_snapshots WHERE night = $1`, nightStr).Scan(&snaps); err != nil {
		t.Fatal(err)
	}
	if snaps != 3 {
		t.Fatalf("snapshots: %d, want 3", snaps)
	}
}

// A retried night run (e.g. after a crash during the refund loop) must not
// pair a player whose stake was already refunded: that would pay out from
// escrow a stake that is no longer there.
func TestNightRetryDoesNotRepairRefundedPlayers(t *testing.T) {
	st := testStore(t)
	lg := ledger.New(st.Pool())
	svc := night.New(testConfig(), st, lg)
	ctx := context.Background()
	nightDate := time.Date(2026, 8, 12, 0, 0, 0, 0, time.UTC)
	nightStr := "2026-08-12"

	a := provisionUser(t, st, lg, "retry-a", 1000)
	b := provisionUser(t, st, lg, "retry-b", 1000)
	if _, _, err := svc.LockPhase(ctx, nightDate); err != nil {
		t.Fatalf("LockPhase: %v", err)
	}

	// Simulate a crashed earlier attempt that refunded a and b, then make
	// them pairable again (as they would be once a crash interrupted the
	// refund loop).
	if err := st.StartNightRun(ctx, nightStr); err != nil {
		t.Fatal(err)
	}
	for _, u := range []string{a, b} {
		tx, err := st.BeginTx(ctx)
		if err != nil {
			t.Fatal(err)
		}
		acct, err := lg.EnsureUserAccount(ctx, tx, u, ledger.CurrencyCash)
		if err != nil {
			t.Fatal(err)
		}
		stake := testConfig().FightStakeCoins
		if _, err := lg.Post(ctx, tx, "refund:"+nightStr+":"+u, "fight_stake_refund",
			map[string]any{"user_id": u, "night": nightStr, "amount": stake},
			[]ledger.Entry{{AccountID: acct, Amount: stake}, {AccountID: ledger.SystemEscrowCashID, Amount: -stake}},
		); err != nil {
			t.Fatal(err)
		}
		if err := tx.Commit(ctx); err != nil {
			t.Fatal(err)
		}
	}

	if err := svc.RunNight(ctx, nightDate); err != nil {
		t.Fatalf("RunNight: %v", err)
	}
	var fights int
	if err := st.Pool().QueryRow(ctx, `SELECT count(*) FROM fights WHERE night = $1`, nightStr).Scan(&fights); err != nil {
		t.Fatal(err)
	}
	if fights != 0 {
		t.Fatalf("refunded players were re-paired: %d fights, want 0", fights)
	}
	if esc, _ := lg.EscrowBalance(ctx); esc != 0 {
		t.Fatalf("escrow balance %d, want 0", esc)
	}
}
