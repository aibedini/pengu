package httpapi

import (
	"errors"
	"net/http"
	"regexp"

	"github.com/jackc/pgx/v5"

	"pengu/internal/ledger"
	"pengu/internal/store"
)

// referralRewardVoucher is paid to the referrer when a referred user
// activates (exactly once, via ledger idempotency).
const referralRewardVoucher = int64(50)

var txHashPattern = regexp.MustCompile(`^0x[a-fA-F0-9]{64}$`)

type activationRequest struct {
	DepositTxHash string `json:"depositTxHash"`
}

type activationResponse struct {
	Status   string `json:"status"`
	Credited struct {
		CashCoins    int64 `json:"cashCoins"`
		VoucherCoins int64 `json:"voucherCoins"`
	} `json:"credited"`
}

// handleActivation implements POST /api/v1/activation (fake-money mode).
func (s *Server) handleActivation(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()

	if _, ok := requireIdempotencyKey(w, r); !ok {
		return
	}
	var req activationRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if !txHashPattern.MatchString(req.DepositTxHash) {
		writeError(w, http.StatusUnprocessableEntity, CodeInvalidDeposit, "depositTxHash must be 0x followed by 64 hex chars")
		return
	}
	if !s.cfg.FakeMoneyMode {
		writeError(w, http.StatusUnprocessableEntity, CodeChainUnavailable, "on-chain deposit verification is not available yet")
		return
	}

	admission, err := s.store.GetAdmission(ctx, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	switch admission.Status {
	case store.AdmissionActive:
		writeError(w, http.StatusConflict, CodeAlreadyActive, "account is already active")
		return
	case store.AdmissionInvited:
		// proceed
	default:
		writeError(w, http.StatusForbidden, CodeForbidden, "only INVITED accounts can activate")
		return
	}

	// Cross-user hash replay: a tx hash may only ever be used by its first
	// claimant.
	if dep, err := s.store.GetDepositByTxHash(ctx, req.DepositTxHash); err == nil {
		if dep.UserID != user.ID {
			writeError(w, http.StatusConflict, CodeDepositAlreadyCredited, "deposit tx hash already used")
			return
		}
	} else if !errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck // no-op after Commit

	if err := s.store.CreateDepositCredited(ctx, tx, user.ID, req.DepositTxHash, float64(s.cfg.ActivationDepositUSDT)); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	cashAcct, err := s.ledger.EnsureUserAccount(ctx, tx, user.ID, ledger.CurrencyCash)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	voucherAcct, err := s.ledger.EnsureUserAccount(ctx, tx, user.ID, ledger.CurrencyVoucher)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	// Mint the activation grant from the system source. The idempotency
	// key is per-user, so an account can only ever be credited once.
	if _, err := s.ledger.Post(ctx, tx, "activation:"+user.ID, "activation_mint",
		map[string]any{"depositTxHash": req.DepositTxHash},
		[]ledger.Entry{
			{AccountID: cashAcct, Amount: s.cfg.ActivationCashCoins},
			{AccountID: ledger.SystemSourceCashID, Amount: -s.cfg.ActivationCashCoins},
			{AccountID: voucherAcct, Amount: s.cfg.ActivationVoucherCoins},
			{AccountID: ledger.SystemSourceVoucherID, Amount: -s.cfg.ActivationVoucherCoins},
		},
	); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	if err := s.store.MarkAdmissionActive(ctx, tx, user.ID); errors.Is(err, store.ErrNotInvited) {
		// Lost a race against a concurrent activation.
		writeError(w, http.StatusConflict, CodeAlreadyActive, "account is already active")
		return
	} else if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	// Pay the referrer exactly once (ledger idempotency + reward_paid flag).
	ref, err := s.store.GetReferralForReferred(ctx, tx, user.ID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		// not referred
	case err != nil:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	case !ref.RewardPaid:
		referrerAcct, err := s.ledger.EnsureUserAccount(ctx, tx, ref.ReferrerUserID, ledger.CurrencyVoucher)
		if err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
		if _, err := s.ledger.Post(ctx, tx, "referral:"+user.ID, "referral_reward",
			map[string]any{"referredUserId": user.ID},
			[]ledger.Entry{
				{AccountID: referrerAcct, Amount: referralRewardVoucher},
				{AccountID: ledger.SystemSourceVoucherID, Amount: -referralRewardVoucher},
			},
		); err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
		if err := s.store.MarkReferralRewardPaid(ctx, tx, user.ID); err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
	}

	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	resp := activationResponse{Status: store.AdmissionActive}
	resp.Credited.CashCoins = s.cfg.ActivationCashCoins
	resp.Credited.VoucherCoins = s.cfg.ActivationVoucherCoins
	writeJSON(w, http.StatusOK, resp)
}
