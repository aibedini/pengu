package httpapi

import (
	"net/http"
	"time"
)

// DTOs matching WalletResponse / Deposit / Withdrawal in the contract.

type depositDTO struct {
	ID           string    `json:"id"`
	TxHash       string    `json:"txHash"`
	AmountUSDT   *float64  `json:"amountUsdt"`
	Status       string    `json:"status"`
	RejectReason *string   `json:"rejectReason"`
	CreatedAt    time.Time `json:"createdAt"`
}

// withdrawalDTO matches the contract's Withdrawal schema. Withdrawals are
// a later phase; the wallet endpoint returns an empty list for now.
type withdrawalDTO struct {
	ID          string    `json:"id"`
	AmountCoins int64     `json:"amountCoins"`
	AmountUSDT  float64   `json:"amountUsdt"`
	FeeUSDT     float64   `json:"feeUsdt"`
	Status      string    `json:"status"`
	TxHash      *string   `json:"txHash"`
	CreatedAt   time.Time `json:"createdAt"`
}

type ledgerEntryDTO struct {
	ID        string    `json:"id"`
	Currency  string    `json:"currency"`
	Amount    int64     `json:"amount"`
	Reason    string    `json:"reason"`
	CreatedAt time.Time `json:"createdAt"`
}

type walletResponse struct {
	Balances          balancesDTO      `json:"balances"`
	CoinsPerUSDT      int64            `json:"coinsPerUsdt"`
	CoinValueToman    int64            `json:"coinValueToman"`
	WithdrawalFeeUSDT int64            `json:"withdrawalFeeUsdt"`
	LinkedWallet      *linkedWalletDTO `json:"linkedWallet"`
	Deposits          []depositDTO     `json:"deposits"`
	Withdrawals       []withdrawalDTO  `json:"withdrawals"`
	Entries           []ledgerEntryDTO `json:"entries"`
}

type linkedWalletDTO struct {
	Address  string    `json:"address"`
	LinkedAt time.Time `json:"linkedAt"`
}

// handleWallet implements GET /api/v1/wallet. Never cached.
func (s *Server) handleWallet(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()

	balances, err := s.ledger.Balances(ctx, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	deposits, err := s.store.ListDeposits(ctx, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	entries, err := s.ledger.ListEntries(ctx, user.ID, 50)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	depositDTOs := make([]depositDTO, 0, len(deposits))
	for _, d := range deposits {
		depositDTOs = append(depositDTOs, depositDTO{
			ID:           d.ID,
			TxHash:       d.TxHash,
			AmountUSDT:   d.AmountUSDT,
			Status:       d.Status,
			RejectReason: d.RejectReason,
			CreatedAt:    d.CreatedAt,
		})
	}
	entryDTOs := make([]ledgerEntryDTO, 0, len(entries))
	for _, e := range entries {
		entryDTOs = append(entryDTOs, ledgerEntryDTO{
			ID:        e.ID,
			Currency:  e.Currency,
			Amount:    e.Amount,
			Reason:    e.Reason,
			CreatedAt: e.CreatedAt,
		})
	}

	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, walletResponse{
		Balances: balancesDTO{
			CashCoins:         balances.CashCoins,
			VoucherCoins:      balances.VoucherCoins,
			ReservedCashCoins: balances.ReservedCashCoins,
		},
		CoinsPerUSDT:      s.cfg.CoinsPerUSDT,
		CoinValueToman:    s.cfg.CoinValueToman,
		WithdrawalFeeUSDT: s.cfg.WithdrawalFeeUSDT,
		LinkedWallet:      nil, // wallet linking is a later phase
		Deposits:          depositDTOs,
		Withdrawals:       []withdrawalDTO{},
		Entries:           entryDTOs,
	})
}
