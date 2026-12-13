// Package admin implements the isolated administrator security domain.
// Player identities and player sessions are intentionally never accepted here.
package admin

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/go-webauthn/webauthn/webauthn"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"pengu/internal/config"
)

const (
	RoleSuperAdmin      = "SUPER_ADMIN"
	RoleOperationsAdmin = "OPERATIONS_ADMIN"
	RoleFinanceAdmin    = "FINANCE_ADMIN"
	RoleRiskAdmin       = "RISK_ADMIN"
	RoleContentAdmin    = "CONTENT_ADMIN"
	RoleReadOnly        = "READ_ONLY"
	RoleGameMaster      = "GAME_MASTER"
	RoleSupport         = "SUPPORT"
	RoleModerator       = "MODERATOR"
)

var (
	ErrNotFound            = errors.New("admin: not found")
	ErrUnauthorized        = errors.New("admin: unauthorized")
	ErrForbidden           = errors.New("admin: forbidden")
	ErrConflict            = errors.New("admin: conflict")
	ErrInvalidEnrollment   = errors.New("admin: invalid or expired enrollment token")
	ErrIdempotencyConflict = errors.New("admin: idempotency key reused with another payload")
)

type Account struct {
	ID             string
	DisplayName    string
	Handle         string
	Role           string
	Status         string
	CreatedAt      time.Time
	LastActiveAt   *time.Time
	Credentials    []webauthn.Credential
	CredentialRows []string
}

func (a Account) WebAuthnID() []byte {
	raw, err := hex.DecodeString(strings.ReplaceAll(a.ID, "-", ""))
	if err != nil || len(raw) == 0 {
		return []byte(a.ID)
	}
	return raw
}
func (a Account) WebAuthnName() string                       { return a.Handle }
func (a Account) WebAuthnDisplayName() string                { return a.DisplayName }
func (a Account) WebAuthnCredentials() []webauthn.Credential { return a.Credentials }

type Session struct {
	ID              string    `json:"-"`
	AdminID         string    `json:"adminId"`
	DisplayName     string    `json:"displayName"`
	Role            string    `json:"role"`
	AuthenticatedAt time.Time `json:"authenticatedAt"`
	StepUpAt        time.Time `json:"-"`
	ExpiresAt       time.Time `json:"expiresAt"`
}

type Service struct {
	pool        *pgxpool.Pool
	wa          *webauthn.WebAuthn
	cfg         config.Config
	permissions map[string]map[string]struct{}
}

func NewService(cfg config.Config, pool *pgxpool.Pool) (*Service, error) {
	wa, err := webauthn.New(&webauthn.Config{
		RPDisplayName: "Penguin World Admin",
		RPID:          cfg.AdminRPID,
		RPOrigins:     cfg.AdminRPOrigins,
	})
	if err != nil {
		return nil, fmt.Errorf("admin: webauthn config: %w", err)
	}
	return &Service{pool: pool, wa: wa, cfg: cfg, permissions: permissionMatrix()}, nil
}

// AllPermissions is every permission the admin surface knows, in the order
// the console lists them. The handlers re-check one on every request.
var AllPermissions = []string{
	"dashboard.view", "users.view", "users.view_sensitive", "users.invite", "users.cancel_invite",
	"users.suspend", "users.unsuspend", "waitlist.view", "waitlist.invite", "penguins.view",
	"inventory.view", "grants.issue", "marketplace.view", "marketplace.manage", "tasks.view",
	"tasks.manage", "fights.view", "fights.control", "fights.emergency_stop", "finance.view",
	"deposits.view", "ledger.view", "ledger.adjust", "withdrawals.view", "withdrawals.approve",
	"risk.view", "risk.act", "analytics.view", "system.view", "config.view", "config.publish",
	"emergency.execute", "audit.view", "admins.manage",
	"game.view", "game.manage", "economy.goods", "sanctions.view", "sanctions.mute", "sanctions.ban",
	"moderation.view", "moderation.act",
}

// AllRoles lists the roles from most to least powerful.
var AllRoles = []string{
	RoleSuperAdmin, RoleGameMaster, RoleOperationsAdmin, RoleFinanceAdmin, RoleRiskAdmin,
	RoleContentAdmin, RoleSupport, RoleModerator, RoleReadOnly,
}

// RolePermissions is the role -> permissions matrix (the console reads it
// from GET /admin/v1/roles, so there is one source of truth).
func RolePermissions() map[string][]string {
	read := []string{"dashboard.view", "users.view", "waitlist.view", "penguins.view", "inventory.view", "marketplace.view", "tasks.view", "fights.view", "finance.view", "deposits.view", "ledger.view", "withdrawals.view", "risk.view", "analytics.view", "system.view", "config.view", "audit.view", "game.view", "sanctions.view", "moderation.view"}
	return map[string][]string{
		RoleSuperAdmin:      AllPermissions,
		RoleGameMaster:      {"dashboard.view", "users.view", "penguins.view", "inventory.view", "grants.issue", "game.view", "game.manage", "economy.goods", "sanctions.view", "sanctions.mute", "sanctions.ban", "moderation.view", "moderation.act", "marketplace.view", "tasks.view", "tasks.manage", "fights.view", "analytics.view", "config.view", "audit.view"},
		RoleOperationsAdmin: {"dashboard.view", "users.view", "users.view_sensitive", "users.invite", "users.cancel_invite", "users.suspend", "users.unsuspend", "waitlist.view", "waitlist.invite", "penguins.view", "inventory.view", "grants.issue", "marketplace.view", "tasks.view", "fights.view", "fights.control", "fights.emergency_stop", "analytics.view", "system.view", "config.view", "audit.view", "game.view", "game.manage", "sanctions.view", "sanctions.mute", "sanctions.ban", "moderation.view"},
		RoleFinanceAdmin:    {"dashboard.view", "users.view", "users.view_sensitive", "finance.view", "deposits.view", "ledger.view", "ledger.adjust", "withdrawals.view", "withdrawals.approve", "analytics.view", "audit.view", "game.view"},
		RoleRiskAdmin:       {"dashboard.view", "users.view", "users.view_sensitive", "users.suspend", "users.unsuspend", "waitlist.view", "fights.view", "risk.view", "risk.act", "analytics.view", "audit.view", "game.view", "sanctions.view", "sanctions.mute", "sanctions.ban", "moderation.view"},
		RoleContentAdmin:    {"dashboard.view", "users.view", "penguins.view", "inventory.view", "marketplace.view", "marketplace.manage", "tasks.view", "tasks.manage", "fights.view", "analytics.view", "config.view", "audit.view", "game.view"},
		RoleSupport:         {"dashboard.view", "users.view", "penguins.view", "inventory.view", "game.view", "sanctions.view", "moderation.view", "fights.view", "tasks.view", "audit.view"},
		RoleModerator:       {"dashboard.view", "users.view", "game.view", "sanctions.view", "sanctions.mute", "moderation.view", "moderation.act", "audit.view"},
		RoleReadOnly:        read,
	}
}

func permissionMatrix() map[string]map[string]struct{} {
	roles := RolePermissions()
	out := make(map[string]map[string]struct{}, len(roles))
	for role, permissions := range roles {
		set := make(map[string]struct{}, len(permissions))
		for _, permission := range permissions {
			set[permission] = struct{}{}
		}
		out[role] = set
	}
	return out
}

func (s *Service) HasPermission(role, permission string) bool {
	_, ok := s.permissions[role][permission]
	return ok
}

func (s *Service) RequiresStepUp(session Session) bool {
	return time.Since(session.StepUpAt) > s.cfg.AdminStepUpTTL
}

func (s *Service) Bootstrap(ctx context.Context) error {
	handle := strings.TrimSpace(s.cfg.AdminBootstrapHandle)
	if handle == "" {
		return nil
	}
	if s.cfg.AdminBootstrapToken == "" {
		return errors.New("admin: ADMIN_BOOTSTRAP_TOKEN is required when ADMIN_BOOTSTRAP_HANDLE is set")
	}
	_, err := s.pool.Exec(ctx, `
		INSERT INTO admin_accounts (display_name, handle, role, status, enrollment_hash, enrollment_expires_at)
		VALUES ($1, $2, 'SUPER_ADMIN', 'INVITED', $3, now() + interval '24 hours')
		ON CONFLICT (handle) DO NOTHING`,
		s.cfg.AdminBootstrapDisplayName, handle, s.hashSecret(s.cfg.AdminBootstrapToken))
	return err
}

func (s *Service) accountByHandle(ctx context.Context, handle string) (Account, error) {
	var a Account
	err := s.pool.QueryRow(ctx, `SELECT id, display_name, handle, role, status, created_at, last_active_at
		FROM admin_accounts WHERE handle=$1`, strings.TrimSpace(handle)).Scan(
		&a.ID, &a.DisplayName, &a.Handle, &a.Role, &a.Status, &a.CreatedAt, &a.LastActiveAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Account{}, ErrNotFound
	}
	if err != nil {
		return Account{}, err
	}
	if err := s.loadCredentials(ctx, &a); err != nil {
		return Account{}, err
	}
	return a, nil
}

func (s *Service) accountByID(ctx context.Context, id string) (Account, error) {
	var a Account
	err := s.pool.QueryRow(ctx, `SELECT id, display_name, handle, role, status, created_at, last_active_at
		FROM admin_accounts WHERE id=$1`, id).Scan(
		&a.ID, &a.DisplayName, &a.Handle, &a.Role, &a.Status, &a.CreatedAt, &a.LastActiveAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Account{}, ErrNotFound
	}
	if err != nil {
		return Account{}, err
	}
	if err := s.loadCredentials(ctx, &a); err != nil {
		return Account{}, err
	}
	return a, nil
}

func (s *Service) loadCredentials(ctx context.Context, a *Account) error {
	rows, err := s.pool.Query(ctx, `SELECT id, credential FROM admin_webauthn_credentials WHERE admin_id=$1 ORDER BY created_at`, a.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var rowID string
		var raw []byte
		if err := rows.Scan(&rowID, &raw); err != nil {
			return err
		}
		var credential webauthn.Credential
		if err := json.Unmarshal(raw, &credential); err != nil {
			return fmt.Errorf("admin: decode credential: %w", err)
		}
		a.CredentialRows = append(a.CredentialRows, rowID)
		a.Credentials = append(a.Credentials, credential)
	}
	return rows.Err()
}

func (s *Service) BeginRegistration(ctx context.Context, handle, enrollmentToken string) (any, string, error) {
	a, err := s.accountByHandle(ctx, handle)
	if err != nil {
		return nil, "", ErrInvalidEnrollment
	}
	// This public ceremony is exclusively for one-time invitations. Allowing an
	// ACTIVE account through here would let somebody who only knows the handle
	// register their own credential. Additional passkeys need a separate,
	// authenticated, recently stepped-up flow.
	if a.Status != "INVITED" {
		return nil, "", ErrInvalidEnrollment
	}
	var expected string
	var expires time.Time
	if err := s.pool.QueryRow(ctx, `SELECT COALESCE(enrollment_hash,''), enrollment_expires_at FROM admin_accounts WHERE id=$1`, a.ID).Scan(&expected, &expires); err != nil || expected == "" || time.Now().After(expires) || !hmac.Equal([]byte(expected), []byte(s.hashSecret(enrollmentToken))) {
		return nil, "", ErrInvalidEnrollment
	}
	creation, data, err := s.wa.BeginRegistration(a)
	if err != nil {
		return nil, "", err
	}
	ceremonyID, err := s.saveCeremony(ctx, a.ID, "REGISTER", data)
	return creation, ceremonyID, err
}

func (s *Service) FinishRegistration(ctx context.Context, ceremonyID string, r *http.Request) error {
	a, data, err := s.takeCeremony(ctx, ceremonyID, "REGISTER")
	if err != nil {
		return err
	}
	credential, err := s.wa.FinishRegistration(a, data, r)
	if err != nil {
		return ErrUnauthorized
	}
	raw, err := json.Marshal(credential)
	if err != nil {
		return err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `INSERT INTO admin_webauthn_credentials (admin_id, credential_id, credential) VALUES ($1,$2,$3)`, a.ID, credential.ID, raw); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE admin_accounts SET status='ACTIVE', enrollment_hash=NULL, enrollment_expires_at=NULL WHERE id=$1`, a.ID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *Service) BeginLogin(ctx context.Context, handle, purpose string) (any, string, error) {
	a, err := s.accountByHandle(ctx, handle)
	if err != nil || a.Status != "ACTIVE" || len(a.Credentials) == 0 {
		return nil, "", ErrUnauthorized
	}
	if purpose != "STEP_UP" {
		purpose = "LOGIN"
	}
	assertion, data, err := s.wa.BeginLogin(a)
	if err != nil {
		return nil, "", err
	}
	ceremonyID, err := s.saveCeremony(ctx, a.ID, purpose, data)
	return assertion, ceremonyID, err
}

func (s *Service) FinishLogin(ctx context.Context, ceremonyID string, r *http.Request, currentSessionID string) (Session, string, error) {
	purpose := "LOGIN"
	if currentSessionID != "" {
		purpose = "STEP_UP"
	}
	a, data, err := s.takeCeremony(ctx, ceremonyID, purpose)
	if err != nil {
		return Session{}, "", err
	}
	credential, err := s.wa.FinishLogin(a, data, r)
	if err != nil {
		return Session{}, "", ErrUnauthorized
	}
	raw, err := json.Marshal(credential)
	if err != nil {
		return Session{}, "", err
	}
	if _, err := s.pool.Exec(ctx, `UPDATE admin_webauthn_credentials SET credential=$1,last_used_at=now() WHERE admin_id=$2 AND credential_id=$3`, raw, a.ID, credential.ID); err != nil {
		return Session{}, "", err
	}
	if currentSessionID != "" {
		if _, err := s.pool.Exec(ctx, `UPDATE admin_auth_sessions SET step_up_at=now() WHERE id=$1 AND admin_id=$2 AND revoked_at IS NULL`, currentSessionID, a.ID); err != nil {
			return Session{}, "", err
		}
		return s.SessionByID(ctx, currentSessionID)
	}
	token, err := randomToken(32)
	if err != nil {
		return Session{}, "", err
	}
	expires := time.Now().Add(s.cfg.AdminSessionTTL)
	var session Session
	err = s.pool.QueryRow(ctx, `INSERT INTO admin_auth_sessions (admin_id,token_hash,expires_at)
		VALUES ($1,$2,$3) RETURNING id,authenticated_at,step_up_at,expires_at`, a.ID, s.hashSecret(token), expires).
		Scan(&session.ID, &session.AuthenticatedAt, &session.StepUpAt, &session.ExpiresAt)
	if err != nil {
		return Session{}, "", err
	}
	session.AdminID, session.DisplayName, session.Role = a.ID, a.DisplayName, a.Role
	_, _ = s.pool.Exec(ctx, `UPDATE admin_accounts SET last_active_at=now() WHERE id=$1`, a.ID)
	return session, token, nil
}

func (s *Service) saveCeremony(ctx context.Context, adminID, purpose string, data *webauthn.SessionData) (string, error) {
	raw, err := json.Marshal(data)
	if err != nil {
		return "", err
	}
	var id string
	err = s.pool.QueryRow(ctx, `INSERT INTO admin_webauthn_ceremonies (admin_id,purpose,session_data,expires_at) VALUES ($1,$2,$3,now()+interval '5 minutes') RETURNING id`, adminID, purpose, raw).Scan(&id)
	return id, err
}

func (s *Service) takeCeremony(ctx context.Context, id, purpose string) (Account, webauthn.SessionData, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Account{}, webauthn.SessionData{}, err
	}
	defer tx.Rollback(ctx)
	var adminID string
	var raw []byte
	err = tx.QueryRow(ctx, `UPDATE admin_webauthn_ceremonies SET used_at=now() WHERE id=$1 AND purpose=$2 AND used_at IS NULL AND expires_at>now() RETURNING admin_id,session_data`, id, purpose).Scan(&adminID, &raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return Account{}, webauthn.SessionData{}, ErrUnauthorized
	}
	if err != nil {
		return Account{}, webauthn.SessionData{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Account{}, webauthn.SessionData{}, err
	}
	a, err := s.accountByID(ctx, adminID)
	if err != nil {
		return Account{}, webauthn.SessionData{}, err
	}
	var data webauthn.SessionData
	if err := json.Unmarshal(raw, &data); err != nil {
		return Account{}, webauthn.SessionData{}, err
	}
	return a, data, nil
}

func (s *Service) Authenticate(ctx context.Context, token string) (Session, error) {
	if token == "" {
		return Session{}, ErrUnauthorized
	}
	var session Session
	err := s.pool.QueryRow(ctx, `SELECT s.id,a.id,a.display_name,a.role,s.authenticated_at,s.step_up_at,s.expires_at
		FROM admin_auth_sessions s JOIN admin_accounts a ON a.id=s.admin_id
		WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now() AND a.status='ACTIVE'`, s.hashSecret(token)).Scan(
		&session.ID, &session.AdminID, &session.DisplayName, &session.Role, &session.AuthenticatedAt, &session.StepUpAt, &session.ExpiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Session{}, ErrUnauthorized
	}
	return session, err
}

func (s *Service) SessionByID(ctx context.Context, id string) (Session, string, error) {
	var session Session
	err := s.pool.QueryRow(ctx, `SELECT s.id,a.id,a.display_name,a.role,s.authenticated_at,s.step_up_at,s.expires_at
		FROM admin_auth_sessions s JOIN admin_accounts a ON a.id=s.admin_id WHERE s.id=$1 AND s.revoked_at IS NULL AND s.expires_at>now()`, id).Scan(
		&session.ID, &session.AdminID, &session.DisplayName, &session.Role, &session.AuthenticatedAt, &session.StepUpAt, &session.ExpiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Session{}, "", ErrUnauthorized
	}
	return session, "", err
}

func (s *Service) Logout(ctx context.Context, sessionID string) error {
	_, err := s.pool.Exec(ctx, `UPDATE admin_auth_sessions SET revoked_at=now() WHERE id=$1`, sessionID)
	return err
}

func (s *Service) HashRequest(body []byte) string {
	h := sha256.Sum256(body)
	return hex.EncodeToString(h[:])
}

func (s *Service) HashOpaque(value string) string { return s.hashSecret(value) }

func GenerateOpaqueToken() (string, error) { return randomToken(32) }

func (s *Service) hashSecret(value string) string {
	h := hmac.New(sha256.New, []byte(s.cfg.AdminSessionSecret))
	h.Write([]byte(value))
	return hex.EncodeToString(h.Sum(nil))
}

func randomToken(bytes int) (string, error) {
	b := make([]byte, bytes)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}
