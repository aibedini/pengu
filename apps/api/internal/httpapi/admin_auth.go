package httpapi

import (
	"errors"
	"net/http"
	"strings"

	adminsvc "pengu/internal/admin"
)

type adminChallengeRequest struct {
	Handle          string `json:"handle"`
	Purpose         string `json:"purpose"`
	EnrollmentToken string `json:"enrollmentToken"`
}

func (s *Server) handleAdminLoginChallenge(w http.ResponseWriter, r *http.Request) {
	if s.adminInitErr != nil || s.admin == nil {
		writeError(w, http.StatusServiceUnavailable, CodeInternal, "admin service unavailable")
		return
	}
	var req adminChallengeRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	options, ceremonyID, err := s.admin.BeginLogin(r.Context(), req.Handle, strings.ToUpper(req.Purpose))
	if err != nil {
		writeError(w, http.StatusUnauthorized, CodeUnauthorized, "invalid admin or passkey unavailable")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ceremonyId": ceremonyID, "publicKey": options})
}

func (s *Server) handleAdminLoginVerify(w http.ResponseWriter, r *http.Request) {
	if s.adminInitErr != nil || s.admin == nil {
		writeError(w, http.StatusServiceUnavailable, CodeInternal, "admin service unavailable")
		return
	}
	ceremonyID := strings.TrimSpace(r.Header.Get("X-Ceremony-ID"))
	if ceremonyID == "" {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "X-Ceremony-ID header required")
		return
	}
	currentSessionID := ""
	if cookie, err := r.Cookie(AdminSessionCookieName); err == nil {
		if session, err := s.admin.Authenticate(r.Context(), cookie.Value); err == nil {
			currentSessionID = session.ID
		}
	}
	session, token, err := s.admin.FinishLogin(r.Context(), ceremonyID, r, currentSessionID)
	if err != nil {
		code := CodeUnauthorized
		status := http.StatusUnauthorized
		if !errors.Is(err, adminsvc.ErrUnauthorized) {
			code, status = CodeInternal, http.StatusInternalServerError
		}
		writeError(w, status, code, "WebAuthn verification failed")
		return
	}
	if token != "" {
		s.setAdminSessionCookie(w, token, session)
	}
	writeJSON(w, http.StatusOK, session)
}

func (s *Server) handleAdminRegistrationChallenge(w http.ResponseWriter, r *http.Request) {
	if s.adminInitErr != nil || s.admin == nil {
		writeError(w, http.StatusServiceUnavailable, CodeInternal, "admin service unavailable")
		return
	}
	var req adminChallengeRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	options, ceremonyID, err := s.admin.BeginRegistration(r.Context(), req.Handle, req.EnrollmentToken)
	if err != nil {
		writeError(w, http.StatusUnauthorized, CodeUnauthorized, "invalid or expired enrollment")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ceremonyId": ceremonyID, "publicKey": options})
}

func (s *Server) handleAdminRegistrationVerify(w http.ResponseWriter, r *http.Request) {
	ceremonyID := strings.TrimSpace(r.Header.Get("X-Ceremony-ID"))
	if ceremonyID == "" {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "X-Ceremony-ID header required")
		return
	}
	if err := s.admin.FinishRegistration(r.Context(), ceremonyID, r); err != nil {
		writeError(w, http.StatusUnauthorized, CodeUnauthorized, "WebAuthn registration failed")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleAdminLogout(w http.ResponseWriter, r *http.Request) {
	session := adminSessionFromContext(r.Context())
	if session != nil {
		_ = s.admin.Logout(r.Context(), session.ID)
	}
	s.clearAdminSessionCookie(w)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleAdminSession(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, adminSessionFromContext(r.Context()))
}
