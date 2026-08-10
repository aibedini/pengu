// Package ledger implements the append-only double-entry ledger on top of
// the ledger_accounts / ledger_transactions / ledger_entries tables.
//
// Rules enforced here (see also README "Rules that matter"):
//   - every transaction sums to zero per currency;
//   - posting is exactly-once via the idempotency key (replay returns the
//     existing transaction);
//   - user balances may never go negative (system source accounts may);
//   - entries are never updated or deleted (DB trigger enforces it too).
package ledger

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Currencies (mirror ledger_accounts.currency CHECK constraint).
const (
	CurrencyCash    = "CASH_COINS"
	CurrencyVoucher = "VOUCHER_COINS"
)

// System account IDs, matching migrations 000003/000004.
const (
	SystemSourceCashID    = "00000000-0000-0000-0000-000000000001"
	SystemSourceVoucherID = "00000000-0000-0000-0000-000000000002"
	SystemSinkCashID      = "00000000-0000-0000-0000-000000000003"
	SystemSinkVoucherID   = "00000000-0000-0000-0000-000000000004"
	SystemEscrowCashID    = "00000000-0000-0000-0000-000000000005"
)

// SystemSource returns the mint/source account for a currency.
func SystemSource(currency string) (string, error) {
	switch currency {
	case CurrencyCash:
		return SystemSourceCashID, nil
	case CurrencyVoucher:
		return SystemSourceVoucherID, nil
	}
	return "", fmt.Errorf("ledger: no system source for currency %q", currency)
}

// SystemSink returns the burn/sink account for a currency.
func SystemSink(currency string) (string, error) {
	switch currency {
	case CurrencyCash:
		return SystemSinkCashID, nil
	case CurrencyVoucher:
		return SystemSinkVoucherID, nil
	}
	return "", fmt.Errorf("ledger: no system sink for currency %q", currency)
}

var (
	// ErrUnbalanced: entries do not sum to zero per currency.
	ErrUnbalanced = errors.New("ledger: entries must sum to zero per currency")
	// ErrInsufficientFunds: posting would drive a user balance negative.
	ErrInsufficientFunds = errors.New("ledger: insufficient funds")
)

// Entry is one side of a transaction: a signed amount against an account.
type Entry struct {
	AccountID string
	Amount    int64
}

// Transaction is a posted (or replayed) ledger transaction.
type Transaction struct {
	ID             string
	IdempotencyKey string
	Reason         string
	CreatedAt      time.Time
	// Existing is true when the idempotency key was already present, i.e.
	// this call was a replay and no new entries were written.
	Existing bool
}

// Balances is a user's current ledger position.
type Balances struct {
	CashCoins         int64
	VoucherCoins      int64
	ReservedCashCoins int64 // holds for fights/withdrawals; always 0 until Phase 6
}

// EntryView is a ledger entry as shown to a user (wallet history).
type EntryView struct {
	ID        string
	Currency  string
	Amount    int64
	Reason    string
	CreatedAt time.Time
}

// DBTX is satisfied by both *pgxpool.Pool and pgx.Tx.
type DBTX interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// Service provides ledger operations.
type Service struct {
	pool *pgxpool.Pool
}

// New builds a Service on the given pool.
func New(pool *pgxpool.Pool) *Service { return &Service{pool: pool} }

// EnsureUserAccount returns the user's ledger account id for a currency,
// creating it if needed. Runs inside the caller's transaction.
func (s *Service) EnsureUserAccount(ctx context.Context, tx pgx.Tx, userID, currency string) (string, error) {
	if _, err := tx.Exec(ctx,
		`INSERT INTO ledger_accounts (user_id, currency) VALUES ($1, $2)
		 ON CONFLICT (user_id, currency) DO NOTHING`,
		userID, currency,
	); err != nil {
		return "", fmt.Errorf("ledger: ensure account: %w", err)
	}
	var id string
	if err := tx.QueryRow(ctx,
		`SELECT id FROM ledger_accounts WHERE user_id = $1 AND currency = $2`,
		userID, currency,
	).Scan(&id); err != nil {
		return "", fmt.Errorf("ledger: fetch account: %w", err)
	}
	return id, nil
}

// Post appends a balanced transaction inside the caller's transaction. If
// idempotencyKey was already posted, the existing transaction is returned
// with Existing=true and no entries are written (exactly-once).
func (s *Service) Post(ctx context.Context, tx pgx.Tx, idempotencyKey, reason string, metadata map[string]any, entries []Entry) (Transaction, error) {
	if idempotencyKey == "" {
		return Transaction{}, fmt.Errorf("ledger: idempotency key required")
	}
	if len(entries) == 0 {
		return Transaction{}, fmt.Errorf("ledger: at least one entry required")
	}
	if metadata == nil {
		metadata = map[string]any{}
	}

	// Validate the zero-sum invariant per currency.
	accountIDs := make([]string, 0, len(entries))
	for _, e := range entries {
		if e.Amount == 0 {
			return Transaction{}, fmt.Errorf("ledger: zero-amount entry for account %s", e.AccountID)
		}
		accountIDs = append(accountIDs, e.AccountID)
	}
	currencyByAccount := map[string]string{}
	rows, err := tx.Query(ctx,
		`SELECT id, currency FROM ledger_accounts WHERE id = ANY($1)`,
		accountIDs,
	)
	if err != nil {
		return Transaction{}, fmt.Errorf("ledger: lookup accounts: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var id, currency string
		if err := rows.Scan(&id, &currency); err != nil {
			return Transaction{}, fmt.Errorf("ledger: scan account: %w", err)
		}
		currencyByAccount[id] = currency
	}
	if err := rows.Err(); err != nil {
		return Transaction{}, fmt.Errorf("ledger: lookup accounts: %w", err)
	}
	sums := map[string]int64{}
	for _, e := range entries {
		currency, ok := currencyByAccount[e.AccountID]
		if !ok {
			return Transaction{}, fmt.Errorf("ledger: unknown account %s", e.AccountID)
		}
		sums[currency] += e.Amount
	}
	for _, sum := range sums {
		if sum != 0 {
			return Transaction{}, ErrUnbalanced
		}
	}

	// Exactly-once: first writer of the idempotency key wins.
	var txn Transaction
	err = tx.QueryRow(ctx,
		`INSERT INTO ledger_transactions (idempotency_key, reason, metadata)
		 VALUES ($1, $2, $3)
		 ON CONFLICT (idempotency_key) DO NOTHING
		 RETURNING id, idempotency_key, reason, created_at`,
		idempotencyKey, reason, metadata,
	).Scan(&txn.ID, &txn.IdempotencyKey, &txn.Reason, &txn.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		txn.Existing = true
		if err := tx.QueryRow(ctx,
			`SELECT id, idempotency_key, reason, created_at FROM ledger_transactions WHERE idempotency_key = $1`,
			idempotencyKey,
		).Scan(&txn.ID, &txn.IdempotencyKey, &txn.Reason, &txn.CreatedAt); err != nil {
			return Transaction{}, fmt.Errorf("ledger: fetch existing transaction: %w", err)
		}
		return txn, nil
	}
	if err != nil {
		return Transaction{}, fmt.Errorf("ledger: insert transaction: %w", err)
	}

	for _, e := range entries {
		if _, err := tx.Exec(ctx,
			`INSERT INTO ledger_entries (transaction_id, account_id, amount) VALUES ($1, $2, $3)`,
			txn.ID, e.AccountID, e.Amount,
		); err != nil {
			return Transaction{}, fmt.Errorf("ledger: insert entry: %w", err)
		}
	}

	// Balance guard: no user account may go negative. System accounts are
	// excluded (the source account legitimately runs negative as it mints).
	var negative int
	if err := tx.QueryRow(ctx,
		`SELECT count(*) FROM (
			SELECT e.account_id
			FROM ledger_entries e
			JOIN ledger_accounts a ON a.id = e.account_id
			WHERE e.account_id = ANY($1) AND a.user_id IS NOT NULL
			GROUP BY e.account_id
			HAVING SUM(e.amount) < 0
		) neg`,
		accountIDs,
	).Scan(&negative); err != nil {
		return Transaction{}, fmt.Errorf("ledger: balance guard: %w", err)
	}
	if negative > 0 {
		return Transaction{}, ErrInsufficientFunds
	}
	return txn, nil
}

// Balances computes a user's current balances as SUM(entries) per account.
// ReservedCashCoins is the user's stake currently held in fight escrow:
// stakes for nights that have been neither settled (user fought) nor
// refunded (user went unmatched), per ledger transaction metadata.
func (s *Service) Balances(ctx context.Context, userID string) (Balances, error) {
	var b Balances
	err := s.pool.QueryRow(ctx,
		`SELECT
			COALESCE(SUM(e.amount) FILTER (WHERE a.currency = $2), 0),
			COALESCE(SUM(e.amount) FILTER (WHERE a.currency = $3), 0)
		 FROM ledger_accounts a
		 LEFT JOIN ledger_entries e ON e.account_id = a.id
		 WHERE a.user_id = $1`,
		userID, CurrencyCash, CurrencyVoucher,
	).Scan(&b.CashCoins, &b.VoucherCoins)
	if err != nil {
		return Balances{}, fmt.Errorf("ledger: balances: %w", err)
	}

	err = s.pool.QueryRow(ctx,
		`WITH stakes AS (
			SELECT t.metadata->>'night' AS night, (t.metadata->>'amount')::bigint AS amount
			FROM ledger_transactions t
			WHERE t.reason = 'fight_stake' AND t.metadata->>'user_id' = $1
		), released AS (
			-- nights where this user's stake came back via refund...
			SELECT t.metadata->>'night' AS night FROM ledger_transactions t
			WHERE t.reason = 'fight_stake_refund' AND t.metadata->>'user_id' = $1
			UNION
			-- ...or via settlement of a fight they played that night
			SELECT f.night::text AS night
			FROM fight_players fp JOIN fights f ON f.id = fp.fight_id
			WHERE fp.user_id = $1::uuid AND f.settled_at IS NOT NULL
		)
		SELECT COALESCE(SUM(s.amount), 0) FROM stakes s
		WHERE s.night NOT IN (SELECT night FROM released)`,
		userID,
	).Scan(&b.ReservedCashCoins)
	if err != nil {
		return Balances{}, fmt.Errorf("ledger: reserved balance: %w", err)
	}
	return b, nil
}

// EscrowBalance returns the total currently held in the fight escrow
// account; a fully settled night leaves it at zero.
func (s *Service) EscrowBalance(ctx context.Context) (int64, error) {
	var total int64
	err := s.pool.QueryRow(ctx,
		`SELECT COALESCE(SUM(amount), 0) FROM ledger_entries WHERE account_id = $1`,
		SystemEscrowCashID,
	).Scan(&total)
	if err != nil {
		return 0, fmt.Errorf("ledger: escrow balance: %w", err)
	}
	return total, nil
}

// ListEntries returns a user's most recent ledger entries, newest first.
func (s *Service) ListEntries(ctx context.Context, userID string, limit int) ([]EntryView, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT e.id, a.currency, e.amount, t.reason, e.created_at
		 FROM ledger_entries e
		 JOIN ledger_accounts a ON a.id = e.account_id
		 JOIN ledger_transactions t ON t.id = e.transaction_id
		 WHERE a.user_id = $1
		 ORDER BY e.created_at DESC, e.id DESC
		 LIMIT $2`,
		userID, limit,
	)
	if err != nil {
		return nil, fmt.Errorf("ledger: list entries: %w", err)
	}
	defer rows.Close()

	out := []EntryView{}
	for rows.Next() {
		var v EntryView
		if err := rows.Scan(&v.ID, &v.Currency, &v.Amount, &v.Reason, &v.CreatedAt); err != nil {
			return nil, fmt.Errorf("ledger: scan entry: %w", err)
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
