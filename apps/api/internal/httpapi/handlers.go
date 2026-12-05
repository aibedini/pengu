package httpapi

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"log"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"

	"pengu/internal/auth"
	"pengu/internal/store"
)

// Response DTOs matching packages/contracts/openapi.yaml schemas.

type userDTO struct {
	ID        string    `json:"id"`
	Username  string    `json:"username"`
	CreatedAt time.Time `json:"createdAt"`
}

type authResponse struct {
	User            userDTO `json:"user"`
	AdmissionStatus string  `json:"admissionStatus"`
}

type meResponse struct {
	User            userDTO     `json:"user"`
	AdmissionStatus string      `json:"admissionStatus"`
	WalletLinked    bool        `json:"walletLinked"`
	Referral        referralDTO `json:"referral"`
}

type referralDTO struct {
	Code           string `json:"code"`
	ReferredCount  int    `json:"referredCount"`
	ActivatedCount int    `json:"activatedCount"`
	VoucherEarned  int64  `json:"voucherEarned"`
}

func toUserDTO(u store.User) userDTO {
	return userDTO{ID: u.ID, Username: u.Username, CreatedAt: u.CreatedAt}
}

// --- handlers ---

func (s *Server) handleHealthz(w http.ResponseWriter, r *http.Request) {
	if err := s.store.Ping(r.Context()); err != nil {
		writeError(w, http.StatusServiceUnavailable, CodeInternal, "database unreachable")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

type credentialsRequest struct {
	Username     string `json:"username"`
	Password     string `json:"password"`
	ReferralCode string `json:"referralCode"`
}

// handleSignup implements POST /api/v1/auth/signup.
func (s *Server) handleSignup(w http.ResponseWriter, r *http.Request) {
	var req credentialsRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if n := len(req.Username); n < 3 || n > 24 {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "username must be 3-24 characters")
		return
	}
	if len(req.Password) < 10 {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "password must be at least 10 characters")
		return
	}
	if req.ReferralCode != "" {
		if n := len(req.ReferralCode); n < 6 || n > 16 {
			writeError(w, http.StatusBadRequest, CodeInvalidRequest, "referralCode must be 6-16 characters")
			return
		}
	}

	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	user, admission, err := s.store.CreateUserWithAdmission(r.Context(), req.Username, hash, s.cfg.PlayerCap(), inviteTTL, req.ReferralCode)
	if errors.Is(err, store.ErrUsernameTaken) {
		writeError(w, http.StatusConflict, CodeUsernameTaken, "username already taken")
		return
	}
	if errors.Is(err, store.ErrInvalidReferral) {
		writeError(w, http.StatusBadRequest, CodeInvalidReferral, "unknown referral code")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	if !s.issueSession(w, r, user.ID) {
		return
	}
	writeJSON(w, http.StatusCreated, authResponse{
		User:            toUserDTO(user),
		AdmissionStatus: admission.Status,
	})
}

// handleLogin implements POST /api/v1/auth/login.
func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var req credentialsRequest
	if !decodeJSON(w, r, &req) {
		return
	}

	user, err := s.store.GetUserByUsername(r.Context(), req.Username)
	if err != nil {
		// Do not reveal whether the username exists.
		writeError(w, http.StatusUnauthorized, CodeUnauthorized, "invalid username or password")
		return
	}
	if err := auth.VerifyPassword(user.PasswordHash, req.Password); err != nil {
		writeError(w, http.StatusUnauthorized, CodeUnauthorized, "invalid username or password")
		return
	}

	if !s.issueSession(w, r, user.ID) {
		return
	}
	admission, err := s.store.GetAdmission(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, authResponse{
		User:            toUserDTO(user),
		AdmissionStatus: admission.Status,
	})
}

// handleLogout implements POST /api/v1/auth/logout.
func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	if cookie, err := r.Cookie(SessionCookieName); err == nil && cookie.Value != "" {
		_ = s.store.DeleteSession(r.Context(), auth.HashSessionToken(cookie.Value))
	}
	s.clearSessionCookie(w)
	w.WriteHeader(http.StatusNoContent)
}

// handleMe implements GET /api/v1/auth/me.
func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	admission, err := s.store.GetAdmission(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	linked, err := s.store.WalletLinked(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	referral, err := s.store.GetReferralInfo(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, meResponse{
		User:            toUserDTO(*user),
		AdmissionStatus: admission.Status,
		WalletLinked:    linked,
		Referral: referralDTO{
			Code:           referral.Code,
			ReferredCount:  referral.ReferredCount,
			ActivatedCount: referral.ActivatedCount,
			VoucherEarned:  referral.VoucherEarned,
		},
	})
}

// handleAdmissionStatus implements GET /api/v1/admission/status (public).
func (s *Server) handleAdmissionStatus(w http.ResponseWriter, r *http.Request) {
	cap, err := s.store.GetCapacity(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"maxActivePlayers": s.cfg.MaxActivePlayers,
		"activeCount":      cap.ActiveCount,
		"capacityFull":     cap.ActiveCount >= s.cfg.PlayerCap(),
	})
}

// handleAdmissionPosition implements GET /api/v1/admission/position (authed).
func (s *Server) handleAdmissionPosition(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	admission, err := s.store.GetAdmission(r.Context(), user.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, CodeNotFound, "no admission record")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status":           admission.Status,
		"waitlistPosition": admission.WaitlistPosition,
		"inviteExpiresAt":  admission.InviteExpiresAt,
	})
}

// issueSession creates a session row and sets the pengu_session cookie.
// Returns false (after writing a 500) on failure.
func (s *Server) issueSession(w http.ResponseWriter, r *http.Request, userID string) bool {
	token, err := auth.GenerateSessionToken()
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return false
	}
	expiresAt := time.Now().Add(s.cfg.SessionTTL)
	if _, err := s.store.CreateSession(r.Context(), userID, auth.HashSessionToken(token), expiresAt); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return false
	}
	s.setSessionCookie(w, token, expiresAt)
	s.recordLoginIP(r, userID)
	return true
}

// recordLoginIP keeps a keyed hash of the sign-in IP (never the IP itself)
// for linked-account detection. Best effort: a failure never blocks a
// sign-in.
func (s *Server) recordLoginIP(r *http.Request, userID string) {
	ip := clientIP(r)
	if ip == "" {
		return
	}
	mac := hmac.New(sha256.New, []byte(s.cfg.SessionSecret))
	mac.Write([]byte("pengu-ip:" + ip))
	if err := s.store.RecordLoginIP(r.Context(), userID, hex.EncodeToString(mac.Sum(nil))); err != nil {
		log.Printf("httpapi: record login ip: %v", err)
	}
}
