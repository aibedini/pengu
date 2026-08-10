// Package httpapi wires the PENGU HTTP API: chi router, middleware and
// handlers implementing the auth + admission surface of
// packages/contracts/openapi.yaml.
package httpapi

import (
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"

	"pengu/internal/config"
	"pengu/internal/ledger"
	"pengu/internal/store"
)

// Server holds the dependencies shared by all handlers.
type Server struct {
	cfg    config.Config
	store  *store.Store
	ledger *ledger.Service

	authLimiter *RateLimiter // signup/login: 10 req/min/IP
}

// NewServer builds a Server.
func NewServer(cfg config.Config, st *store.Store) *Server {
	return &Server{
		cfg:         cfg,
		store:       st,
		ledger:      ledger.New(st.Pool()),
		authLimiter: NewRateLimiter(10.0/60.0, 10), // 10 per minute per IP
	}
}

// Router assembles the chi router with all middleware and routes.
// The contract server URL is http://localhost:8080/api/v1.
func (s *Server) Router() http.Handler {
	r := chi.NewRouter()
	r.Use(recoveryMiddleware)
	r.Use(loggingMiddleware)

	r.Get("/healthz", s.handleHealthz)

	r.Route("/api/v1", func(r chi.Router) {
		r.Route("/auth", func(r chi.Router) {
			r.With(s.authLimiter.Middleware).Post("/signup", s.handleSignup)
			r.With(s.authLimiter.Middleware).Post("/login", s.handleLogin)
			r.With(s.requireAuth).Post("/logout", s.handleLogout)
			r.With(s.requireAuth).Get("/me", s.handleMe)
		})
		r.Route("/admission", func(r chi.Router) {
			r.Get("/status", s.handleAdmissionStatus)
			r.With(s.requireAuth).Get("/position", s.handleAdmissionPosition)
		})
		r.Route("/penguin", func(r chi.Router) {
			r.With(s.requireAuth).Get("/", s.handleGetPenguin)
			r.With(s.requireAuth).Put("/loadout", s.handlePutLoadout)
		})
		r.With(s.requireAuth).Post("/activation", s.handleActivation)
		r.Route("/market", func(r chi.Router) {
			r.With(s.requireAuth).Get("/catalog", s.handleMarketCatalog)
			r.With(s.requireAuth).Post("/purchase", s.handleMarketPurchase)
		})
		r.Route("/tasks", func(r chi.Router) {
			r.With(s.requireAuth).Get("/", s.handleListTasks)
			r.With(s.requireAuth).Post("/{taskKey}/complete", s.handleCompleteTask)
		})
		r.With(s.requireAuth).Get("/wallet", s.handleWallet)
		r.With(s.requireAuth).Get("/home", s.handleHome)
		r.Route("/leaderboard", func(r chi.Router) {
			r.Get("/", s.handleLeaderboard)
			r.With(s.requireAuth).Get("/me", s.handleLeaderboardMe)
		})
		r.Route("/dev", func(r chi.Router) {
			r.Post("/run-fight", s.handleDevRunFight)
		})
			r.Post("/run-fight", s.handleDevRunFight)
		})
		r.Route("/battle", func(r chi.Router) {
			r.With(s.requireAuth).Get("/today", s.handleBattleToday)
			r.With(s.requireAuth).Get("/fights/{fightId}", s.handleFightDetail)
		})
	})

	r.NotFound(func(w http.ResponseWriter, _ *http.Request) {
		writeError(w, http.StatusNotFound, CodeNotFound, "not found")
	})
	r.MethodNotAllowed(func(w http.ResponseWriter, _ *http.Request) {
		writeError(w, http.StatusMethodNotAllowed, CodeInvalidRequest, "method not allowed")
	})
	return r
}

// inviteTTL is how long a signup-time invitation stays valid.
const inviteTTL = 48 * time.Hour
