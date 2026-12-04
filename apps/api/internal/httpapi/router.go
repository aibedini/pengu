// Package httpapi wires the PENGU HTTP API: chi router, middleware and
// handlers implementing the auth + admission surface of
// packages/contracts/openapi.yaml.
package httpapi

import (
	"context"
	"net"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"

	adminsvc "pengu/internal/admin"
	"pengu/internal/config"
	"pengu/internal/hideout"
	"pengu/internal/ledger"
	"pengu/internal/store"
)

// Server holds the dependencies shared by all handlers.
type Server struct {
	cfg          config.Config
	store        *store.Store
	ledger       *ledger.Service
	admin        *adminsvc.Service
	adminInitErr error

	authLimiter      *RateLimiter // player signup/login: 10 req/min/IP
	adminAuthLimiter *RateLimiter // admin WebAuthn ceremonies: 6 req/min/IP

	// trustedProxies are peers whose X-Forwarded-For is believed
	// (TRUSTED_PROXY_CIDRS). Empty means RemoteAddr is the client IP.
	trustedProxies []*net.IPNet

	leaderboardCache     *ttlCache[[]store.LeaderboardRow]
	hideout              *hideout.Service
	hideoutActionLimiter *RateLimiter // hideout mutations: 2 req/s per user, burst 5
}

// NewServer builds a Server.
func NewServer(cfg config.Config, st *store.Store) *Server {
	adminService, adminErr := adminsvc.NewService(cfg, st.Pool())
	if adminErr == nil {
		adminErr = adminService.Bootstrap(context.Background())
	}
	srv := &Server{
		cfg:                  cfg,
		store:                st,
		ledger:               ledger.New(st.Pool()),
		admin:                adminService,
		adminInitErr:         adminErr,
		authLimiter:          NewRateLimiter(10.0/60.0, 10), // 10 per minute per IP
		adminAuthLimiter:     NewRateLimiter(6.0/60.0, 6),   // 6 per minute per IP
		trustedProxies:       ParseTrustedProxies(cfg.TrustedProxyCIDRs),
		leaderboardCache:     newTTLCache[[]store.LeaderboardRow](leaderboardCacheTTL),
		hideout:              hideout.New(st.Pool()),
		hideoutActionLimiter: NewRateLimiter(2, 5),
	}
	// Drop idle buckets so per-IP / per-user limiter maps stay bounded.
	// (Previously never started: the maps grew for the life of the process.)
	for _, rl := range []*RateLimiter{srv.authLimiter, srv.adminAuthLimiter, srv.hideoutActionLimiter} {
		go rl.cleanupLoop(time.Minute, 10*time.Minute, nil)
	}
	return srv
}

// Router assembles the chi router with all middleware and routes.
// The contract server URL is http://localhost:8080/api/v1.
func (s *Server) Router() http.Handler {
	r := chi.NewRouter()
	r.Use(recoveryMiddleware)
	r.Use(s.realIPMiddleware)
	r.Use(loggingMiddleware)

	r.Get("/healthz", s.handleHealthz)
	s.mountAdminRoutes(r)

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
		r.Route("/hideout", func(r chi.Router) {
			r.With(s.requireAuth).Get("/", s.handleGetHideout)
			r.Get("/catalog", s.handleHideoutCatalog)
			r.With(s.requireAuth).Post("/buildings/{slot}/upgrade", s.handleUpgradeBuilding)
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
