// Package httpapi wires the PENGU HTTP API: chi router, middleware and
// handlers implementing the auth + admission surface of
// packages/contracts/openapi.yaml.
package httpapi

import (
	"context"
	"log"
	"net"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/redis/go-redis/v9"

	adminsvc "pengu/internal/admin"
	"pengu/internal/config"
	"pengu/internal/family"
	"pengu/internal/hideout"
	"pengu/internal/ledger"
	"pengu/internal/notify"
	"pengu/internal/progress"
	"pengu/internal/social"
	"pengu/internal/store"
)

// Server holds the dependencies shared by all handlers.
type Server struct {
	cfg          config.Config
	store        *store.Store
	ledger       *ledger.Service
	admin        *adminsvc.Service
	adminInitErr error

	authLimiter      limiter // player signup/login: 10 req/min/IP
	adminAuthLimiter limiter // admin WebAuthn ceremonies: 6 req/min/IP

	// trustedProxies are peers whose X-Forwarded-For is believed
	// (TRUSTED_PROXY_CIDRS). Empty means RemoteAddr is the client IP.
	trustedProxies []*net.IPNet

	leaderboardCache     *ttlCache[[]store.LeaderboardRow]
	rankCache            *ttlCache[[]rankEntry]
	hideout              *hideout.Service
	hideoutActionLimiter limiter // hideout mutations: 2 req/s per user, burst 5
	turfCache            *ttlCache[cityTurf]
	turfLiveCache        *ttlCache[turfLiveDTO]
	social               *social.Service
	progress             *progress.Service
	family               *family.Service
	notify               *notify.Service
	messageLimiter       limiter // messages: 1 req/s per user, burst 5
	activity             activityTracker
	// todoSources add items to the "what now?" list (families, bounties...).
	todoSources []func(ctx context.Context, userID string) []todoItem
}

// NewServer builds a Server.
func NewServer(cfg config.Config, st *store.Store) *Server {
	adminService, adminErr := adminsvc.NewService(cfg, st.Pool())
	if adminErr == nil {
		adminErr = adminService.Bootstrap(context.Background())
	}
	// With VALKEY_URL set, limits are shared by every API replica; without
	// it each process keeps its own buckets (fine for a single replica).
	var kv redis.UniversalClient
	if cfg.ValkeyURL != "" {
		opts, err := redis.ParseURL(cfg.ValkeyURL)
		if err != nil {
			log.Printf("httpapi: invalid VALKEY_URL, using process-local rate limits: %v", err)
		} else {
			kv = redis.NewClient(opts)
		}
	}
	srv := &Server{
		cfg:                  cfg,
		store:                st,
		ledger:               ledger.New(st.Pool()),
		admin:                adminService,
		adminInitErr:         adminErr,
		authLimiter:          newLimiter(kv, "auth", 10.0/60.0, 10),     // 10 per minute per IP
		adminAuthLimiter:     newLimiter(kv, "admin-auth", 6.0/60.0, 6), // 6 per minute per IP
		trustedProxies:       ParseTrustedProxies(cfg.TrustedProxyCIDRs),
		leaderboardCache:     newTTLCache[[]store.LeaderboardRow](leaderboardCacheTTL),
		rankCache:            newTTLCache[[]rankEntry](leaderboardCacheTTL),
		hideout:              hideout.New(st.Pool()),
		hideoutActionLimiter: newLimiter(kv, "hideout", 2, 5),
		turfCache:            newTTLCache[cityTurf](turfCacheTTL),
		turfLiveCache:        newTTLCache[turfLiveDTO](turfLiveCacheTTL),
		social:               social.New(st.Pool()),
		messageLimiter:       newLimiter(kv, "messages", 1, 5),
	}
	srv.progress = progress.New(st.Pool(), srv.hideout, srv.gameTimezone())
	srv.notify = notify.New(st.Pool(), cfg)
	srv.family = family.New(st.Pool(), srv.hideout, srv.gameTimezone())
	srv.todoSources = append(srv.todoSources, srv.tutorialTodo, srv.familyTodo, srv.bountyTodo, srv.inviteTodo, srv.crimeTodo, srv.heistTodo, srv.eventTodo, srv.passTodo, srv.pveTodo, srv.chestTodo, srv.blockTodo, srv.expeditionTodo)
	return srv
}

// newLimiter returns a Valkey-backed limiter when kv is set, else a
// process-local one. Local buckets (including the shared limiter's
// fallback) are pruned when idle so the maps stay bounded.
func newLimiter(kv redis.UniversalClient, name string, rate, burst float64) limiter {
	if kv != nil {
		l := NewSharedRateLimiter(kv, name, rate, burst)
		go l.fallback.cleanupLoop(time.Minute, 10*time.Minute, nil)
		return l
	}
	l := NewRateLimiter(rate, burst)
	go l.cleanupLoop(time.Minute, 10*time.Minute, nil)
	return l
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
		s.mountFamilyRoutes(r)
		s.mountBountyRoutes(r)
		s.mountShareRoutes(r)
		s.mountCrimeRoutes(r)
		s.mountHeistRoutes(r)
		s.mountEventRoutes(r)
		s.mountPassRoutes(r)
		s.mountShopRoutes(r)
		s.mountNotifyRoutes(r)
		s.mountPveRoutes(r)
		s.mountRankingRoutes(r)
		s.mountChestRoutes(r)
		s.mountVacationRoutes(r)
		s.mountExpeditionRoutes(r)
		s.mountHallRoutes(r)
		r.Route("/auth", func(r chi.Router) {
			r.With(limitByIP(s.authLimiter)).Post("/signup", s.handleSignup)
			r.With(limitByIP(s.authLimiter)).Post("/login", s.handleLogin)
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
		r.With(s.requireAuth).Get("/todo", s.handleTodo)
		r.With(s.requireAuth).Get("/tutorial", s.handleTutorial)
		r.With(s.requireAuth).Post("/tutorial/fight", s.handleTutorialFight)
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
			r.With(s.requireAuth).Post("/district", s.handleMoveDistrict)
			r.With(s.requireAuth).Post("/research/{tech}", s.handleResearch)
			r.With(s.requireAuth).Put("/crew", s.handleAssignCrew)
			r.With(s.requireAuth).Post("/crew/hire", s.handleHireCrew)
			r.With(s.requireAuth).Post("/crew/dismiss", s.handleDismissCrew)
		})
		r.Route("/hideouts", func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Get("/", s.handleListHideouts)
			r.Post("/", s.handleFoundHideout)
			r.Post("/transfer", s.handleTransfer)
			r.Post("/{id}/select", s.handleSelectHideout)
		})
		r.Route("/godfather", func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Get("/", s.handleGodfather)
			r.Post("/claim", s.handleClaimFavor)
		})
		r.Route("/mentor", func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Get("/", s.handleMentor)
			r.Post("/claim", s.handleClaimMentor)
		})
		r.Route("/raids", func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Get("/", s.handleRaidBoard)
			r.Post("/{hideoutId}/scout", s.handleScout)
			r.Post("/{hideoutId}/attack", s.handleRaid)
		})
		r.With(s.requireAuth).Get("/turf", s.handleTurf)
		r.With(s.requireAuth).Get("/turf/live", s.handleTurfLive)
		r.Route("/rivalries", func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Get("/", s.handleRivalries)
			r.Post("/", s.handleCreateRivalry)
			r.Post("/{id}/accept", s.handleAcceptRivalry)
			r.Post("/{id}/decline", s.handleDeclineRivalry)
		})
		r.With(s.requireAuth).Get("/district/works", s.handleDistrictWorks)
		r.Route("/trade", func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Get("/", s.handleTradeBook)
			r.Post("/offers", s.handleCreateOffer)
			r.Post("/offers/{id}/buy", s.handleBuyOffer)
			r.Post("/offers/{id}/cancel", s.handleCancelOffer)
		})
		r.With(s.requireAuth).Post("/district/works/donate", s.handleDonate)
		r.Route("/messages", func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Get("/", s.handleConversations)
			r.Get("/{username}", s.handleThread)
			r.Post("/{username}", s.handleSendMessage)
		})
		r.Route("/district-chat", func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Get("/", s.handleDistrictRoom)
			r.Post("/", s.handlePostDistrictRoom)
		})
		r.With(s.requireAuth).Put("/blocks/{username}", s.handleBlock)
		r.With(s.requireAuth).Delete("/blocks/{username}", s.handleBlock)
		r.Route("/notifications", func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Get("/", s.handleNotifications)
			r.Post("/read", s.handleReadNotifications)
		})
		r.With(s.requireAuth).Get("/unread", s.handleUnread)
		r.With(s.requireAuth).Get("/progress", s.handleProgress)
		r.With(s.requireAuth).Post("/streak/claim", s.handleClaimStreak)
		r.With(s.requireAuth).Get("/missions", s.handleMissions)
		r.With(s.requireAuth).Post("/missions/{key}/claim", s.handleClaimMission)
		r.With(s.requireAuth).Get("/wallet", s.handleWallet)
		r.With(s.requireAuth).Get("/home", s.handleHome)
		r.Route("/leaderboard", func(r chi.Router) {
			r.With(s.optionalAuth).Get("/", s.handleLeaderboard)
			r.With(s.requireAuth).Get("/me", s.handleLeaderboardMe)
		})
		r.Route("/dev", func(r chi.Router) {
			r.Post("/run-fight", s.handleDevRunFight)
		})
		r.With(s.requireAuth).Get("/season", s.handleSeason)
		r.With(s.requireAuth).Post("/season/rewards/{season}/claim", s.handleClaimSeasonReward)
		r.Route("/street", func(r chi.Router) {
			r.Use(s.requireAuth)
			r.Get("/", s.handleStreet)
			r.Post("/fight", s.handleStreetFight)
		})
		r.Route("/battle", func(r chi.Router) {
			r.With(s.requireAuth).Get("/today", s.handleBattleToday)
			r.With(s.requireAuth).Get("/fights/{fightId}", s.handleFightDetail)
			r.With(s.requireAuth).Get("/fights/{fightId}/verify", s.handleFightVerify)
			r.With(s.requireAuth).Get("/build", s.handleGetFightBuild)
			r.With(s.requireAuth).Get("/opponent", s.handleOpponent)
			r.With(s.requireAuth).Post("/sandbox", s.handleSandbox)
			r.With(s.requireAuth).Get("/fights/{fightId}/analysis", s.handleFightAnalysis)
			r.With(s.requireAuth).Put("/build", s.handlePutFightBuild)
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
