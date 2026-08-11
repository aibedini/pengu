package httpapi

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net/http"
	"strings"

	adminsvc "pengu/internal/admin"
)

const AdminSessionCookieName = "pengu_admin_session"

type adminContextKey int

const ctxAdminSession adminContextKey = iota

// requireAdminOrigin is a CSRF backstop for the cookie-authenticated admin
// surface. SameSite=Strict remains enabled on the session cookie, but an
// explicit Origin allowlist also protects deployments whose proxy or browser
// behavior changes that assumption. Non-browser clients may omit Origin in
// development; production mutations must always provide it.
func (s *Server) requireAdminOrigin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet || r.Method == http.MethodHead || r.Method == http.MethodOptions {
			next.ServeHTTP(w, r)
			return
		}
		origin := strings.TrimRight(strings.TrimSpace(r.Header.Get("Origin")), "/")
		if origin == "" {
			if s.cfg.IsProduction() {
				writeError(w, http.StatusForbidden, CodeForbidden, "admin mutation origin required")
				return
			}
			next.ServeHTTP(w, r)
			return
		}
		for _, allowed := range s.cfg.AdminRPOrigins {
			if origin == strings.TrimRight(strings.TrimSpace(allowed), "/") {
				next.ServeHTTP(w, r)
				return
			}
		}
		writeError(w, http.StatusForbidden, CodeForbidden, "admin mutation origin denied")
	})
}

func adminSessionFromContext(ctx context.Context) *adminsvc.Session {
	session, _ := ctx.Value(ctxAdminSession).(*adminsvc.Session)
	return session
}

func (s *Server) requireAdminAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if s.adminInitErr != nil || s.admin == nil {
			writeError(w, http.StatusServiceUnavailable, CodeInternal, "admin service unavailable")
			return
		}
		cookie, err := r.Cookie(AdminSessionCookieName)
		if err != nil || cookie.Value == "" {
			writeError(w, http.StatusUnauthorized, CodeUnauthorized, "admin authentication required")
			return
		}
		session, err := s.admin.Authenticate(r.Context(), cookie.Value)
		if err != nil {
			s.clearAdminSessionCookie(w)
			writeError(w, http.StatusUnauthorized, CodeUnauthorized, "invalid or expired admin session")
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxAdminSession, &session)))
	})
}

func (s *Server) requireAdminPermission(permission string, stepUp bool) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return s.requireAdminAuth(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			session := adminSessionFromContext(r.Context())
			if session == nil || !s.admin.HasPermission(session.Role, permission) {
				writeError(w, http.StatusForbidden, CodeForbidden, "admin permission denied")
				return
			}
			if stepUp && s.admin.RequiresStepUp(*session) {
				writeError(w, http.StatusForbidden, "STEP_UP_REQUIRED", "recent WebAuthn verification required")
				return
			}
			next.ServeHTTP(w, r)
		}))
	}
}

func (s *Server) setAdminSessionCookie(w http.ResponseWriter, token string, session adminsvc.Session) {
	http.SetCookie(w, &http.Cookie{
		Name: AdminSessionCookieName, Value: token, Path: "/admin/v1", Expires: session.ExpiresAt,
		MaxAge: int(session.ExpiresAt.Sub(session.AuthenticatedAt).Seconds()), HttpOnly: true,
		Secure: s.cfg.IsProduction(), SameSite: http.SameSiteStrictMode,
	})
}

func (s *Server) clearAdminSessionCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{Name: AdminSessionCookieName, Value: "", Path: "/admin/v1", MaxAge: -1, HttpOnly: true, Secure: s.cfg.IsProduction(), SameSite: http.SameSiteStrictMode})
}

func requestID(r *http.Request) string {
	if id := strings.TrimSpace(r.Header.Get("X-Request-ID")); id != "" && len(id) <= 128 {
		return id
	}
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "request-unavailable"
	}
	return hex.EncodeToString(b)
}
