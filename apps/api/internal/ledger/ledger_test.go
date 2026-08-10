package ledger_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/jackc/pgx/v5"

	"pengu/internal/ledger"
	"pengu/internal/store"
)

// Ledger invariant tests need a real PostgreSQL (the append-only trigger
// and unique idempotency key live in the DB). Gated like the other
// integration tests on PENGU_TEST_DATABASE_URL.
func testStore(t *testing.T) *store.Store {
	t.Helper()
	url := os.Getenv("PENGU_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("PENGU_TEST_DATABASE_URL not set; skipping integration test")
	}
	ctx := context.Background()
	st, err := store.New(ctx, url+"&search_path=pengu_test_ledger%2Cpublic")
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(st.Close)

	// Extensions are database-global; keep them in public so parallel test
	// packages don't drop them from under each other.
	if _, err := st.ExecForTest(ctx,
		`CREATE EXTENSION IF NOT EXISTS pgcrypto SCHEMA public;
		 CREATE EXTENSION IF NOT EXISTS citext SCHEMA public;`); err != nil {
		t.Fatalf("create extensions: %v", err)
	}
	if _, err := st.ExecForTest(ctx, `DROP SCHEMA IF EXISTS pengu_test_ledger CASCADE; CREATE SCHEMA pengu_test_ledger;`); err != nil {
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

// createUser inserts a bare user row and returns its id.
func createUser(t *testing.T, st *store.Store, username string) string {
	t.Helper()
	var id string
	err := st.Pool().QueryRow(context.Background(),
		`INSERT INTO users (username, password_hash, referral_code)
		 VALUES ($1, 'x', $2) RETURNING id`,
		username, "CODE"+username,
	).Scan(&id)
	if err != nil {
		t.Fatalf("create user: %v", err)
	}
	return id
}

func TestLedgerInvariants(t *testing.T) {
	st := testStore(t)
	svc := ledger.New(st.Pool())
	ctx := context.Background()
	userID := createUser(t, st, "ledger-user")

	// helper: run fn in a tx and commit
	inTx := func(fn func(tx pgx.Tx) error) error {
		tx, err := st.BeginTx(ctx)
		if err != nil {
			return err
		}
		defer tx.Rollback(ctx) //nolint:errcheck
		if err := fn(tx); err != nil {
			return err
		}
		return tx.Commit(ctx)
	}

	var cashAcct, voucherAcct string
	err := inTx(func(tx pgx.Tx) error {
		var err error
		cashAcct, err = svc.EnsureUserAccount(ctx, tx, userID, ledger.CurrencyCash)
		if err != nil {
			return err
		}
		voucherAcct, err = svc.EnsureUserAccount(ctx, tx, userID, ledger.CurrencyVoucher)
		return err
	})
	if err != nil {
		t.Fatalf("ensure accounts: %v", err)
	}

	// --- balanced mint posts and reflects in balances ---
	err = inTx(func(tx pgx.Tx) error {
		_, err := svc.Post(ctx, tx, "test:mint-1", "test_mint", nil, []ledger.Entry{
			{AccountID: cashAcct, Amount: 100},
			{AccountID: ledger.SystemSourceCashID, Amount: -100},
		})
		return err
	})
	if err != nil {
		t.Fatalf("balanced post: %v", err)
	}
	bal, err := svc.Balances(ctx, userID)
	if err != nil {
		t.Fatalf("balances: %v", err)
	}
	if bal.CashCoins != 100 || bal.VoucherCoins != 0 || bal.ReservedCashCoins != 0 {
		t.Fatalf("balances after mint: %+v", bal)
	}

	// --- idempotent replay returns the existing tx, no double credit ---
	var first, replay ledger.Transaction
	err = inTx(func(tx pgx.Tx) error {
		var err error
		first, err = svc.Post(ctx, tx, "test:mint-2", "test_mint", nil, []ledger.Entry{
			{AccountID: voucherAcct, Amount: 50},
			{AccountID: ledger.SystemSourceVoucherID, Amount: -50},
		})
		return err
	})
	if err != nil {
		t.Fatalf("first post: %v", err)
	}
	err = inTx(func(tx pgx.Tx) error {
		var err error
		replay, err = svc.Post(ctx, tx, "test:mint-2", "test_mint", nil, []ledger.Entry{
			{AccountID: voucherAcct, Amount: 50},
			{AccountID: ledger.SystemSourceVoucherID, Amount: -50},
		})
		return err
	})
	if err != nil {
		t.Fatalf("replay post: %v", err)
	}
	if !replay.Existing || replay.ID != first.ID {
		t.Fatalf("replay: Existing=%v first=%s replay=%s", replay.Existing, first.ID, replay.ID)
	}
	bal, _ = svc.Balances(ctx, userID)
	if bal.VoucherCoins != 50 {
		t.Fatalf("replay double-credited: voucher balance %d", bal.VoucherCoins)
	}

	// --- unbalanced entries are rejected (per currency) ---
	err = inTx(func(tx pgx.Tx) error {
		_, err := svc.Post(ctx, tx, "test:unbalanced", "test", nil, []ledger.Entry{
			{AccountID: cashAcct, Amount: 10},
			{AccountID: ledger.SystemSourceCashID, Amount: -5},
		})
		return err
	})
	if !errors.Is(err, ledger.ErrUnbalanced) {
		t.Fatalf("unbalanced: got %v, want ErrUnbalanced", err)
	}
	err = inTx(func(tx pgx.Tx) error {
		// cash leg balances, voucher leg does not
		_, err := svc.Post(ctx, tx, "test:unbalanced-2", "test", nil, []ledger.Entry{
			{AccountID: cashAcct, Amount: 5},
			{AccountID: ledger.SystemSourceCashID, Amount: -5},
			{AccountID: voucherAcct, Amount: 7},
		})
		return err
	})
	if !errors.Is(err, ledger.ErrUnbalanced) {
		t.Fatalf("mixed-currency unbalanced: got %v, want ErrUnbalanced", err)
	}

	// --- balance guard: user accounts cannot go negative ---
	err = inTx(func(tx pgx.Tx) error {
		_, err := svc.Post(ctx, tx, "test:overspend", "test_spend", nil, []ledger.Entry{
			{AccountID: cashAcct, Amount: -150},
			{AccountID: ledger.SystemSinkCashID, Amount: 150},
		})
		return err
	})
	if !errors.Is(err, ledger.ErrInsufficientFunds) {
		t.Fatalf("overspend: got %v, want ErrInsufficientFunds", err)
	}
	bal, _ = svc.Balances(ctx, userID)
	if bal.CashCoins != 100 {
		t.Fatalf("balance changed after rejected spend: %d", bal.CashCoins)
	}

	// A spend within funds is fine.
	err = inTx(func(tx pgx.Tx) error {
		_, err := svc.Post(ctx, tx, "test:spend-ok", "test_spend", nil, []ledger.Entry{
			{AccountID: cashAcct, Amount: -100},
			{AccountID: ledger.SystemSinkCashID, Amount: 100},
		})
		return err
	})
	if err != nil {
		t.Fatalf("spend within funds: %v", err)
	}
	bal, _ = svc.Balances(ctx, userID)
	if bal.CashCoins != 0 {
		t.Fatalf("balance after spend: %d, want 0", bal.CashCoins)
	}

	// --- append-only trigger blocks UPDATE and DELETE ---
	if _, err := st.ExecForTest(ctx, `UPDATE ledger_entries SET amount = 999`); err == nil {
		t.Fatal("UPDATE on ledger_entries was not blocked")
	}
	if _, err := st.ExecForTest(ctx, `DELETE FROM ledger_entries`); err == nil {
		t.Fatal("DELETE on ledger_entries was not blocked")
	}

	// --- entry history ---
	entries, err := svc.ListEntries(ctx, userID, 10)
	if err != nil {
		t.Fatalf("list entries: %v", err)
	}
	// User entries: +100 cash (mint), +50 voucher (mint), -100 cash (spend).
	if len(entries) != 3 {
		t.Fatalf("entry history: got %d entries, want 3", len(entries))
	}
	if entries[0].Amount != -100 || entries[0].Reason != "test_spend" {
		t.Fatalf("newest entry first: %+v", entries[0])
	}
}
