package store

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"math/big"
	"time"

	"github.com/jackc/pgx/v5"
)

var (
	// ErrInvalidReferral: signup referenced an unknown referral code.
	ErrInvalidReferral = errors.New("store: unknown referral code")
	// errReferralCodeCollision: generated code hit the unique index; the
	// caller retries with a fresh code.
	errReferralCodeCollision = errors.New("store: referral code collision")
)

// referralAlphabet excludes ambiguous characters (0/O, 1/I/L).
const referralAlphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"

// ReferralCodeLength is the length of generated referral codes.
const ReferralCodeLength = 8

// NewReferralCode generates a random human-friendly referral code.
func NewReferralCode() (string, error) {
	out := make([]byte, ReferralCodeLength)
	max := big.NewInt(int64(len(referralAlphabet)))
	for i := range out {
		n, err := rand.Int(rand.Reader, max)
		if err != nil {
			return "", fmt.Errorf("store: generate referral code: %w", err)
		}
		out[i] = referralAlphabet[n.Int64()]
	}
	return string(out), nil
}

// ReferralInfo is the user's own referral summary for GET /auth/me.
type ReferralInfo struct {
	Code           string
	ReferredCount  int
	ActivatedCount int
	VoucherEarned  int64
}

// GetReferralInfo returns the user's referral code and referral stats.
// voucherEarned is derived from the ledger (reason 'referral_reward') so
// it always matches what was actually paid.
func (s *Store) GetReferralInfo(ctx context.Context, userID string) (ReferralInfo, error) {
	var info ReferralInfo
	err := s.pool.QueryRow(ctx,
		`SELECT u.referral_code,
			(SELECT count(*) FROM referrals r WHERE r.referrer_user_id = u.id),
			(SELECT count(*) FROM referrals r WHERE r.referrer_user_id = u.id AND r.activated_at IS NOT NULL),
			COALESCE((
				SELECT SUM(e.amount) FROM ledger_entries e
				JOIN ledger_accounts a ON a.id = e.account_id
				JOIN ledger_transactions t ON t.id = e.transaction_id
				WHERE a.user_id = u.id AND a.currency = 'VOUCHER_COINS' AND t.reason = 'referral_reward'
			), 0)
		 FROM users u WHERE u.id = $1`,
		userID,
	).Scan(&info.Code, &info.ReferredCount, &info.ActivatedCount, &info.VoucherEarned)
	if err != nil {
		return ReferralInfo{}, fmt.Errorf("store: referral info: %w", err)
	}
	return info, nil
}

// Referral is a row of the referrals table.
type Referral struct {
	ID             string
	ReferrerUserID string
	ReferredUserID string
	CreatedAt      time.Time
	ActivatedAt    *time.Time
	RewardPaid     bool
}

// GetReferralForReferred fetches the referral row for a referred user,
// pgx.ErrNoRows when the user was not referred. Runs inside the caller's
// transaction (row is locked FOR UPDATE).
func (s *Store) GetReferralForReferred(ctx context.Context, tx pgx.Tx, referredUserID string) (Referral, error) {
	var r Referral
	err := tx.QueryRow(ctx,
		`SELECT id, referrer_user_id, referred_user_id, created_at, activated_at, reward_paid
		 FROM referrals WHERE referred_user_id = $1 FOR UPDATE`,
		referredUserID,
	).Scan(&r.ID, &r.ReferrerUserID, &r.ReferredUserID, &r.CreatedAt, &r.ActivatedAt, &r.RewardPaid)
	if err != nil {
		return Referral{}, err
	}
	return r, nil
}

// MarkReferralRewardPaid records the referral reward payout on the row.
func (s *Store) MarkReferralRewardPaid(ctx context.Context, tx pgx.Tx, referredUserID string) error {
	if _, err := tx.Exec(ctx,
		`UPDATE referrals SET reward_paid = true, activated_at = now() WHERE referred_user_id = $1`,
		referredUserID,
	); err != nil {
		return fmt.Errorf("store: mark referral rewarded: %w", err)
	}
	return nil
}

// ErrNotInvited is returned by MarkAdmissionActive when the user is not in
// INVITED status (e.g. already ACTIVE — guards concurrent double activations).
var ErrNotInvited = errors.New("store: admission is not INVITED")

// MarkAdmissionActive flips an INVITED admission to ACTIVE.
func (s *Store) MarkAdmissionActive(ctx context.Context, tx pgx.Tx, userID string) error {
	tag, err := tx.Exec(ctx,
		`UPDATE admissions SET status = $2, activated_at = now()
		 WHERE user_id = $1 AND status = $3`,
		userID, AdmissionActive, AdmissionInvited,
	)
	if err != nil {
		return fmt.Errorf("store: mark admission active: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrNotInvited
	}
	return nil
}
