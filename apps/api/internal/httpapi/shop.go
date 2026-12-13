package httpapi

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"pengu/internal/hideout"
)

// Coin conveniences. Coins are real money, so they only buy looks and
// time, never fight power (buildings play no part in fights, see
// fight.go). Every coin goes through the ledger with an idempotency key.
//
//   - Build speed-up: finish the running build now. 1 coin per started
//     5 minutes left, at least 1; VIP pays 20% less.
//   - VIP («ویژه»): 30 days for 500 coins. The VIP frame and name colour
//     while it lasts, and cheaper speed-ups. No second build queue, no
//     energy, no power.

const (
	speedupMinutesPerCoin = 5
	vipPrice              = 500
	vipDays               = 30
	vipSpeedupPercent     = 80
	CodePriceChanged      = "PRICE_CHANGED"
)

// vipCosmetics are worn only while VIP is active.
var vipCosmetics = map[string]bool{"frame_vip": true, "color_vip": true}

func (s *Server) vipUntil(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, userID string) *time.Time {
	var until time.Time
	if err := q.QueryRow(ctx, `SELECT until FROM player_vip WHERE user_id = $1 AND until > now()`, userID).Scan(&until); err != nil {
		return nil
	}
	return &until
}

func speedupPrice(remaining time.Duration, vip bool) int64 {
	if remaining <= 0 {
		return 0
	}
	mins := int64((remaining + time.Minute - 1) / time.Minute)
	price := (mins + speedupMinutesPerCoin - 1) / speedupMinutesPerCoin
	if vip {
		price = (price*vipSpeedupPercent + 99) / 100
	}
	if price < 1 {
		price = 1
	}
	return price
}

type runningBuild struct {
	ID          string    `json:"id"`
	Building    string    `json:"building"`
	TargetLevel int       `json:"targetLevel"`
	FinishesAt  time.Time `json:"finishesAt"`
}

// currentBuild is the user's running build in their selected hideout.
func currentBuild(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, userID string, lock bool) (*runningBuild, error) {
	sql := `SELECT b.id, b.building, b.target_level, b.finishes_at FROM build_queue b JOIN hideouts h ON h.id = b.hideout_id
		 WHERE h.user_id = $1 AND b.status = 'BUILDING' AND b.finishes_at > now()
		 ORDER BY h.selected_at DESC, b.finishes_at LIMIT 1`
	if lock {
		sql += ` FOR UPDATE OF b`
	}
	var b runningBuild
	err := q.QueryRow(ctx, sql, userID).Scan(&b.ID, &b.Building, &b.TargetLevel, &b.FinishesAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &b, nil
}

// GET /hideout/speedup: the price to finish the running build now.
func (s *Server) handleSpeedupQuote(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	b, err := currentBuild(r.Context(), s.store.Pool(), user.ID, false)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	vip := s.vipUntil(r.Context(), s.store.Pool(), user.ID) != nil
	w.Header().Set("Cache-Control", "no-store")
	if b == nil {
		writeJSON(w, http.StatusOK, map[string]any{"build": nil, "price": 0, "vip": vip})
		return
	}
	left := time.Until(b.FinishesAt)
	writeJSON(w, http.StatusOK, map[string]any{"build": b, "secondsLeft": int(left.Seconds()), "price": speedupPrice(left, vip), "vip": vip})
}

type speedupRequest struct {
	Currency string `json:"currency"`
	MaxPrice int64  `json:"maxPrice"`
}

// POST /hideout/speedup: pay coins to finish the running build now. The
// client sends the price it showed; if the server's price is higher the
// buy is refused with PRICE_CHANGED, so nobody pays more than they saw.
func (s *Server) handleSpeedup(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	key, ok := requireIdempotencyKey(w, r)
	if !ok {
		return
	}
	var req speedupRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	b, err := currentBuild(ctx, tx, user.ID, true)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if b == nil {
		writeError(w, http.StatusConflict, CodeNoBuild, "nothing is being built")
		return
	}
	left := time.Until(b.FinishesAt)
	price := speedupPrice(left, s.vipUntil(ctx, tx, user.ID) != nil)
	if price > req.MaxPrice {
		writeError(w, http.StatusConflict, CodePriceChanged, "the price changed")
		return
	}
	existing, err := s.spendCoins(ctx, tx, user.ID, req.Currency, price, "speedup:"+user.ID+":"+key, "build_speedup",
		map[string]any{"queueId": b.ID, "seconds": int(left.Seconds()), "currency": req.Currency})
	if err != nil {
		writeSpendError(w, err)
		return
	}
	if existing {
		// A replay of a speed-up already paid: nothing more to do.
		writeJSON(w, http.StatusOK, map[string]any{"price": price, "finishesAt": b.FinishesAt})
		return
	}
	finishes, err := s.hideout.SpeedUp(ctx, tx, b.ID, left+time.Second)
	if errors.Is(err, hideout.ErrNoBuild) {
		writeError(w, http.StatusConflict, CodeNoBuild, "nothing is being built")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if _, err := tx.Exec(ctx, `INSERT INTO build_speedups (user_id, queue_id, seconds, price, currency) VALUES ($1, $2, $3, $4, $5)`,
		user.ID, b.ID, int(left.Seconds()), price, req.Currency); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	// Reading the hideout completes the build right away.
	_, _ = s.hideout.Get(ctx, user.ID)
	writeJSON(w, http.StatusOK, map[string]any{"price": price, "finishesAt": finishes})
}

// GET /vip
func (s *Server) handleVIP(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	until := s.vipUntil(r.Context(), s.store.Pool(), user.ID)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{
		"active": until != nil, "until": until, "price": vipPrice, "days": vipDays,
		"speedupPercent": vipSpeedupPercent, "cosmetics": []string{"frame_vip", "color_vip"},
	})
}

type vipBuyRequest struct {
	Currency string `json:"currency"`
}

// POST /vip: buy (or extend) 30 days of VIP with coins.
func (s *Server) handleBuyVIP(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	key, ok := requireIdempotencyKey(w, r)
	if !ok {
		return
	}
	var req vipBuyRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	existing, err := s.spendCoins(ctx, tx, user.ID, req.Currency, vipPrice, "vip:"+user.ID+":"+key, "vip",
		map[string]any{"days": vipDays, "currency": req.Currency})
	if err != nil {
		writeSpendError(w, err)
		return
	}
	var until time.Time
	if existing {
		_ = tx.QueryRow(ctx, `SELECT until FROM player_vip WHERE user_id = $1`, user.ID).Scan(&until)
	} else if err := tx.QueryRow(ctx, `
		INSERT INTO player_vip (user_id, until, months) VALUES ($1, now() + make_interval(days => $2), 1)
		ON CONFLICT (user_id) DO UPDATE SET until = GREATEST(player_vip.until, now()) + make_interval(days => $2), months = player_vip.months + 1
		RETURNING until`, user.ID, vipDays).Scan(&until); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"active": true, "until": until})
}

func (s *Server) mountShopRoutes(r chi.Router) {
	r.Group(func(r chi.Router) {
		r.Use(s.requireAuth)
		r.Get("/hideout/speedup", s.handleSpeedupQuote)
		r.Post("/hideout/speedup", s.handleSpeedup)
		r.Get("/vip", s.handleVIP)
		r.Post("/vip", s.handleBuyVIP)
	})
}
