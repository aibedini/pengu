// Package store provides the PostgreSQL access layer for the PENGU API.
// It uses a pgx/v5 connection pool with hand-written SQL (no codegen).
package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Admission statuses (mirrors admissions.status CHECK constraint and the
// AdmissionStatus enum in packages/contracts/openapi.yaml).
const (
	AdmissionWaitlisted = "WAITLISTED"
	AdmissionInvited    = "INVITED"
	AdmissionActive     = "ACTIVE"
	AdmissionSuspended  = "SUSPENDED"
)

// ErrUsernameTaken is returned when signup hits the users.username unique
// constraint.
var ErrUsernameTaken = errors.New("store: username already taken")

// User is a row of the users table.
type User struct {
	ID           string
	Username     string
	PasswordHash string
	CreatedAt    time.Time
}

// Admission is a row of the admissions table.
type Admission struct {
	UserID           string
	Status           string
	WaitlistPosition *int
	InvitedAt        *time.Time
	InviteExpiresAt  *time.Time
	ActivatedAt      *time.Time
	SuspendedAt      *time.Time
}

// Session is a row of the sessions table.
type Session struct {
	ID        string
	UserID    string
	ExpiresAt time.Time
	CreatedAt time.Time
	// Banned is true while an admin ban (player_sanctions) is in force.
	Banned bool
}

// Store wraps a pgx connection pool.
type Store struct {
	pool *pgxpool.Pool
}

// New creates a connection pool from a postgres URL and verifies it with a
// ping.
func New(ctx context.Context, databaseURL string) (*Store, error) {
	cfg, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		return nil, fmt.Errorf("store: parse database url: %w", err)
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("store: connect: %w", err)
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("store: ping: %w", err)
	}
	return &Store{pool: pool}, nil
}

// Close closes the connection pool.
func (s *Store) Close() { s.pool.Close() }

// Pool exposes the underlying pool for services that need their own
// queries (e.g. the ledger package).
func (s *Store) Pool() *pgxpool.Pool { return s.pool }

// BeginTx starts a transaction for multi-step operations composed by
// callers (activation, market purchase, task completion).
func (s *Store) BeginTx(ctx context.Context) (pgx.Tx, error) {
	return s.pool.BeginTx(ctx, pgx.TxOptions{})
}

// Ping verifies database connectivity (used by /healthz).
func (s *Store) Ping(ctx context.Context) error { return s.pool.Ping(ctx) }

// ExecForTest runs raw SQL against the pool. It exists so tests (and future
// migration tooling) can apply schema files; handlers must use the typed
// query helpers instead.
func (s *Store) ExecForTest(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error) {
	return s.pool.Exec(ctx, sql, args...)
}

// isUniqueViolation reports whether err is a PostgreSQL unique_violation.
func isUniqueViolation(err error) bool {
	return uniqueConstraint(err) != ""
}

// uniqueConstraint returns the constraint name of a unique_violation, or "".
func uniqueConstraint(err error) string {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return pgErr.ConstraintName
	}
	return ""
}

// --- Users ---

// GetUserByUsername fetches a user by case-insensitive username (citext).
func (s *Store) GetUserByUsername(ctx context.Context, username string) (User, error) {
	var u User
	err := s.pool.QueryRow(ctx,
		`SELECT id, username::text, password_hash, created_at FROM users WHERE username = $1`,
		username,
	).Scan(&u.ID, &u.Username, &u.PasswordHash, &u.CreatedAt)
	if err != nil {
		return User{}, err
	}
	return u, nil
}

// --- Signup with transactional capacity check ---

// CreateUserWithAdmission inserts a user and its admission row inside a
// single transaction. The capacity_counters row is locked with
// SELECT ... FOR UPDATE so concurrent signups serialize on the capacity
// check: while active_count < maxActivePlayers the user is INVITED (and
// active_count is incremented); otherwise the user is WAITLISTED with the
// next monotonic waitlist_position. A fresh referral_code is generated for
// the user; when referralCode is non-empty it must name an existing user's
// code, and a referrals row is recorded. Returns ErrUsernameTaken on
// username conflict and ErrInvalidReferral on an unknown referral code.
func (s *Store) CreateUserWithAdmission(ctx context.Context, username, passwordHash string, maxActivePlayers int, inviteTTL time.Duration, referralCode string) (User, Admission, error) {
	// The (astronomically unlikely) referral_code collision aborts the tx;
	// retry with a fresh code a few times.
	for attempt := 0; attempt < 3; attempt++ {
		code, err := NewReferralCode()
		if err != nil {
			return User{}, Admission{}, err
		}
		u, a, err := s.createUserWithAdmission(ctx, username, passwordHash, maxActivePlayers, inviteTTL, code, referralCode)
		if errors.Is(err, errReferralCodeCollision) {
			continue
		}
		return u, a, err
	}
	return User{}, Admission{}, fmt.Errorf("store: could not allocate a unique referral code")
}

func (s *Store) createUserWithAdmission(ctx context.Context, username, passwordHash string, maxActivePlayers int, inviteTTL time.Duration, ownCode, referralCode string) (User, Admission, error) {
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return User{}, Admission{}, fmt.Errorf("store: begin tx: %w", err)
	}
	defer tx.Rollback(ctx) //nolint:errcheck // no-op after Commit

	// Serialize all concurrent signups on the single capacity counter row.
	var activeCount int
	if err := tx.QueryRow(ctx,
		`SELECT active_count FROM capacity_counters WHERE id = true FOR UPDATE`,
	).Scan(&activeCount); err != nil {
		return User{}, Admission{}, fmt.Errorf("store: lock capacity counter: %w", err)
	}

	// Resolve the referrer inside the tx so the referral row is atomic
	// with the signup. The new user cannot be its own referrer: it does
	// not exist when the code is looked up.
	var referrerID string
	if referralCode != "" {
		err := tx.QueryRow(ctx,
			`SELECT id FROM users WHERE referral_code = $1`,
			referralCode,
		).Scan(&referrerID)
		if errors.Is(err, pgx.ErrNoRows) {
			return User{}, Admission{}, ErrInvalidReferral
		}
		if err != nil {
			return User{}, Admission{}, fmt.Errorf("store: lookup referral code: %w", err)
		}
	}

	var u User
	err = tx.QueryRow(ctx,
		`INSERT INTO users (username, password_hash, referral_code)
		 VALUES ($1, $2, $3)
		 RETURNING id, username::text, password_hash, created_at`,
		username, passwordHash, ownCode,
	).Scan(&u.ID, &u.Username, &u.PasswordHash, &u.CreatedAt)
	if err != nil {
		switch uniqueConstraint(err) {
		case "users_username_key":
			return User{}, Admission{}, ErrUsernameTaken
		case "users_referral_code_key":
			return User{}, Admission{}, errReferralCodeCollision
		}
		return User{}, Admission{}, fmt.Errorf("store: insert user: %w", err)
	}

	if referrerID != "" {
		if _, err := tx.Exec(ctx,
			`INSERT INTO referrals (referrer_user_id, referred_user_id) VALUES ($1, $2)`,
			referrerID, u.ID,
		); err != nil {
			return User{}, Admission{}, fmt.Errorf("store: insert referral: %w", err)
		}
	}

	var a Admission
	if activeCount < maxActivePlayers {
		// Capacity available: invite immediately and consume one slot.
		if _, err := tx.Exec(ctx,
			`UPDATE capacity_counters SET active_count = active_count + 1 WHERE id = true`,
		); err != nil {
			return User{}, Admission{}, fmt.Errorf("store: bump capacity counter: %w", err)
		}
		err = tx.QueryRow(ctx,
			`INSERT INTO admissions (user_id, status, invited_at, invite_expires_at)
			 VALUES ($1, $2, now(), $3)
			 RETURNING user_id, status, waitlist_position, invited_at, invite_expires_at, activated_at, suspended_at`,
			u.ID, AdmissionInvited, time.Now().Add(inviteTTL),
		).Scan(&a.UserID, &a.Status, &a.WaitlistPosition, &a.InvitedAt, &a.InviteExpiresAt, &a.ActivatedAt, &a.SuspendedAt)
	} else {
		// Full: append to the waitlist with the next monotonic position.
		err = tx.QueryRow(ctx,
			`INSERT INTO admissions (user_id, status, waitlist_position)
			 VALUES ($1, $2, (SELECT COALESCE(MAX(waitlist_position), 0) + 1 FROM admissions))
			 RETURNING user_id, status, waitlist_position, invited_at, invite_expires_at, activated_at, suspended_at`,
			u.ID, AdmissionWaitlisted,
		).Scan(&a.UserID, &a.Status, &a.WaitlistPosition, &a.InvitedAt, &a.InviteExpiresAt, &a.ActivatedAt, &a.SuspendedAt)
	}
	if err != nil {
		return User{}, Admission{}, fmt.Errorf("store: insert admission: %w", err)
	}

	// Starter state: base stats, empty loadout, starter (COMMON) items.
	if err := provisionNewPlayer(ctx, tx, u.ID); err != nil {
		return User{}, Admission{}, err
	}

	if err := tx.Commit(ctx); err != nil {
		return User{}, Admission{}, fmt.Errorf("store: commit signup: %w", err)
	}
	return u, a, nil
}

// --- Sessions ---

// CreateSession stores a new session row for the given token hash.
func (s *Store) CreateSession(ctx context.Context, userID, tokenHash string, expiresAt time.Time) (Session, error) {
	var sess Session
	err := s.pool.QueryRow(ctx,
		`INSERT INTO sessions (user_id, token_hash, expires_at)
		 VALUES ($1, $2, $3)
		 RETURNING id, user_id, expires_at, created_at`,
		userID, tokenHash, expiresAt,
	).Scan(&sess.ID, &sess.UserID, &sess.ExpiresAt, &sess.CreatedAt)
	if err != nil {
		return Session{}, fmt.Errorf("store: create session: %w", err)
	}
	return sess, nil
}

// GetSessionUser resolves a session token hash to the owning user,
// returning pgx.ErrNoRows if the session does not exist or is expired.
func (s *Store) GetSessionUser(ctx context.Context, tokenHash string) (User, Session, error) {
	var u User
	var sess Session
	err := s.pool.QueryRow(ctx,
		`SELECT u.id, u.username::text, u.password_hash, u.created_at,
		        s.id, s.user_id, s.expires_at, s.created_at,
		        EXISTS (SELECT 1 FROM player_sanctions ps WHERE ps.user_id = u.id AND ps.kind = 'BAN'
		                AND ps.lifted_at IS NULL AND (ps.until IS NULL OR ps.until > now()))
		 FROM sessions s
		 JOIN users u ON u.id = s.user_id
		 WHERE s.token_hash = $1 AND s.expires_at > now()`,
		tokenHash,
	).Scan(&u.ID, &u.Username, &u.PasswordHash, &u.CreatedAt,
		&sess.ID, &sess.UserID, &sess.ExpiresAt, &sess.CreatedAt, &sess.Banned)
	if err != nil {
		return User{}, Session{}, err
	}
	return u, sess, nil
}

// DeleteSession removes a session by token hash (logout).
func (s *Store) DeleteSession(ctx context.Context, tokenHash string) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM sessions WHERE token_hash = $1`, tokenHash)
	if err != nil {
		return fmt.Errorf("store: delete session: %w", err)
	}
	return nil
}

// DeleteExpiredSessions removes expired sessions; called periodically by
// the worker. Returns the number of rows removed.
func (s *Store) DeleteExpiredSessions(ctx context.Context) (int64, error) {
	tag, err := s.pool.Exec(ctx, `DELETE FROM sessions WHERE expires_at <= now()`)
	if err != nil {
		return 0, fmt.Errorf("store: delete expired sessions: %w", err)
	}
	return tag.RowsAffected(), nil
}

// --- Admission ---

// GetAdmission fetches the admission row for a user.
func (s *Store) GetAdmission(ctx context.Context, userID string) (Admission, error) {
	var a Admission
	err := s.pool.QueryRow(ctx,
		`SELECT user_id, status, waitlist_position, invited_at, invite_expires_at, activated_at, suspended_at
		 FROM admissions WHERE user_id = $1`,
		userID,
	).Scan(&a.UserID, &a.Status, &a.WaitlistPosition, &a.InvitedAt, &a.InviteExpiresAt, &a.ActivatedAt, &a.SuspendedAt)
	if err != nil {
		return Admission{}, err
	}
	return a, nil
}

// Capacity is the public capacity snapshot for /admission/status.
type Capacity struct {
	ActiveCount int
}

// GetCapacity reads the current active_count.
func (s *Store) GetCapacity(ctx context.Context) (Capacity, error) {
	var c Capacity
	err := s.pool.QueryRow(ctx,
		`SELECT active_count FROM capacity_counters WHERE id = true`,
	).Scan(&c.ActiveCount)
	if err != nil {
		return Capacity{}, fmt.Errorf("store: read capacity: %w", err)
	}
	return c, nil
}

// WalletLinked reports whether the user has a linked wallet.
func (s *Store) WalletLinked(ctx context.Context, userID string) (bool, error) {
	var exists bool
	err := s.pool.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM wallets WHERE user_id = $1)`,
		userID,
	).Scan(&exists)
	if err != nil {
		return false, fmt.Errorf("store: check wallet: %w", err)
	}
	return exists, nil
}
