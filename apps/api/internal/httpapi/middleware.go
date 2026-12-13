package httpapi

import (
	"context"
	"log"
	"net/http"
	"time"

	"pengu/internal/auth"
	"pengu/internal/store"
)

// SessionCookieName is the session cookie from the contract's `session`
// security scheme.
const SessionCookieName = "pengu_session"

type ctxKey int

const ctxUserKey ctxKey = iota

// UserFromContext returns the authenticated user, or nil.
func UserFromContext(ctx context.Context) *store.User {
	u, _ := ctx.Value(ctxUserKey).(*store.User)
	return u
}

// statusWriter captures the response status for request logging.
type statusWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusWriter) WriteHeader(code int) {
	w.status = code
	w.ResponseWriter.WriteHeader(code)
}

// loggingMiddleware logs one line per request.
func loggingMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(sw, r)
		log.Printf("http %s %s %d %s (%s)", r.Method, r.URL.Path, sw.status, time.Since(start).Round(time.Microsecond), clientIP(r))
	})
}

// recoveryMiddleware converts panics into the contract's 500 error shape.
func recoveryMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if rec := recover(); rec != nil {
				log.Printf("http PANIC %s %s: %v", r.Method, r.URL.Path, rec)
				writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			}
		}()
		next.ServeHTTP(w, r)
	})
}

// requireAuth resolves the pengu_session cookie to a user and stores it in
// the request context. Unauthenticated requests get the contract's 401.
func (s *Server) requireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cookie, err := r.Cookie(SessionCookieName)
		if err != nil || cookie.Value == "" {
			writeError(w, http.StatusUnauthorized, CodeUnauthorized, "authentication required")
			return
		}
		user, sess, err := s.store.GetSessionUser(r.Context(), auth.HashSessionToken(cookie.Value))
		if err != nil {
			writeError(w, http.StatusUnauthorized, CodeUnauthorized, "invalid or expired session")
			return
		}
		if sess.Banned {
			writeError(w, http.StatusForbidden, CodeAccountBanned, "this account is banned")
			return
		}
		s.markActive(user.ID)
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxUserKey, &user)))
	})
}

// optionalAuth attaches the signed-in user when the session cookie is
// valid and lets anonymous requests through unchanged (public pages that
// mark the caller's own row, like the leaderboard).
func (s *Server) optionalAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if cookie, err := r.Cookie(SessionCookieName); err == nil && cookie.Value != "" {
			if user, sess, err := s.store.GetSessionUser(r.Context(), auth.HashSessionToken(cookie.Value)); err == nil && !sess.Banned {
				r = r.WithContext(context.WithValue(r.Context(), ctxUserKey, &user))
			}
		}
		next.ServeHTTP(w, r)
	})
}

// setSessionCookie writes the session cookie: HttpOnly, SameSite=Lax,
// Secure only in production, 7-day TTL by default (config SESSION_TTL_HOURS).
func (s *Server) setSessionCookie(w http.ResponseWriter, token string, expiresAt time.Time) {
	http.SetCookie(w, &http.Cookie{
		Name:     SessionCookieName,
		Value:    token,
		Path:     "/",
		Expires:  expiresAt,
		MaxAge:   int(time.Until(expiresAt).Seconds()),
		HttpOnly: true,
		Secure:   s.cfg.IsProduction(),
		SameSite: http.SameSiteLaxMode,
	})
}

// clearSessionCookie expires the session cookie immediately.
func (s *Server) clearSessionCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name:     SessionCookieName,
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   s.cfg.IsProduction(),
		SameSite: http.SameSiteLaxMode,
	})
}
