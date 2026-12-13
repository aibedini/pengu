package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5"

	"pengu/internal/ledger"
)

// spendCoins debits coins into the system sink inside the caller's tx,
// through the ledger (the only way money moves). The key makes it
// exactly-once: a replay returns existing=true and moves nothing. Coins
// only ever buy looks and convenience, never fight power.
func (s *Server) spendCoins(ctx context.Context, tx pgx.Tx, userID, currency string, amount int64, key, reason string, meta map[string]any) (existing bool, err error) {
	if currency != ledger.CurrencyCash && currency != ledger.CurrencyVoucher {
		return false, errBadCurrency
	}
	acct, err := s.ledger.EnsureUserAccount(ctx, tx, userID, currency)
	if err != nil {
		return false, err
	}
	sink, err := ledger.SystemSink(currency)
	if err != nil {
		return false, err
	}
	txn, err := s.ledger.Post(ctx, tx, key, reason, meta, []ledger.Entry{
		{AccountID: acct, Amount: -amount},
		{AccountID: sink, Amount: amount},
	})
	if err != nil {
		return false, err
	}
	return txn.Existing, nil
}

var errBadCurrency = errors.New("currency must be CASH_COINS or VOUCHER_COINS")

// writeSpendError maps spendCoins errors to responses; true when handled.
func writeSpendError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, errBadCurrency):
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, err.Error())
	case errors.Is(err, ledger.ErrInsufficientFunds):
		writeError(w, http.StatusPaymentRequired, CodeInsufficientFunds, "insufficient funds")
	default:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
	}
}
