package httpapi

import (
	"context"
	"errors"
	"math/rand/v2"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"pengu/internal/hideout"
)

// Penguin expeditions («سفر پنگوئن»): the player's penguin goes on one
// timed trip at a time and comes back with fish, goods and XP. Longer trips
// pay more per trip and less per hour, so both a quick check-in and a
// night away are worth it. The reward is rolled by the server when the trip
// starts and shown only when the penguin is back. Never coins.

type expeditionDest struct {
	Key      string `json:"key"`
	Minutes  int    `json:"minutes"`
	MinLevel int    `json:"minLevel"`
	// Base and per-level amounts; ±20% at random.
	fish, fishPer   int64
	racket, rackPer int64
	rare, rarePer   int64
	XP              int    `json:"xp"`
	cosmetic        string // rare find, 5%
}

var expeditionDests = []expeditionDest{
	{Key: "harbor", Minutes: 30, MinLevel: 1, fish: 60, fishPer: 15, XP: 3},
	{Key: "ice_market", Minutes: 120, MinLevel: 2, fish: 150, fishPer: 40, racket: 20, rackPer: 5, XP: 8},
	{Key: "old_mine", Minutes: 240, MinLevel: 5, fish: 100, fishPer: 20, rare: 15, rarePer: 4, XP: 12},
	{Key: "north_pole", Minutes: 480, MinLevel: 10, fish: 400, fishPer: 80, rare: 30, rarePer: 6, XP: 25, cosmetic: "frame_explorer"},
}

const expeditionStories = 4

// Codes for expeditions.
const (
	CodeExpeditionBusy = "EXPEDITION_BUSY"
	CodeNotBackYet     = "NOT_BACK_YET"
	CodeNoExpedition   = "NO_EXPEDITION"
)

type expeditionReward struct {
	Goods    map[string]int64 `json:"goods"`
	XP       int              `json:"xp"`
	Cosmetic *string          `json:"cosmetic"`
}

type expeditionView struct {
	ID        string            `json:"id"`
	Dest      string            `json:"dest"`
	StartedAt time.Time         `json:"startedAt"`
	EndsAt    time.Time         `json:"endsAt"`
	Back      bool              `json:"back"`
	Story     int               `json:"story"`
	Reward    *expeditionReward `json:"reward"` // only once back
	ClaimedAt *time.Time        `json:"claimedAt"`
}

func destOf(key string) (expeditionDest, bool) {
	for _, d := range expeditionDests {
		if d.Key == key {
			return d, true
		}
	}
	return expeditionDest{}, false
}

func jitter(n int64) int64 {
	if n <= 0 {
		return 0
	}
	return n * int64(80+rand.IntN(41)) / 100
}

func rollExpedition(d expeditionDest, level int, racket string, ownsCosmetic bool) expeditionReward {
	l := int64(max(level, 1))
	r := expeditionReward{Goods: map[string]int64{hideout.Fish: jitter(d.fish + d.fishPer*l)}, XP: d.XP}
	if d.racket > 0 {
		r.Goods[racket] += jitter(d.racket + d.rackPer*l)
	}
	if d.rare > 0 {
		rare := []string{hideout.Ice, hideout.Pearls, hideout.Contraband, hideout.Arms}[rand.IntN(4)]
		r.Goods[rare] += jitter(d.rare + d.rarePer*l)
	}
	if d.cosmetic != "" && !ownsCosmetic && rand.IntN(100) < 5 {
		c := d.cosmetic
		r.Cosmetic = &c
	}
	return r
}

func (s *Server) expeditions(ctx context.Context, userID string) (*expeditionView, []expeditionView, error) {
	rows, err := s.store.Pool().Query(ctx, `SELECT id, dest, started_at, ends_at, story, reward, claimed_at FROM expeditions
		WHERE user_id = $1 ORDER BY started_at DESC LIMIT 6`, userID)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	var current *expeditionView
	history := []expeditionView{}
	now := time.Now()
	for rows.Next() {
		var e expeditionView
		var r expeditionReward
		if err := rows.Scan(&e.ID, &e.Dest, &e.StartedAt, &e.EndsAt, &e.Story, &r, &e.ClaimedAt); err != nil {
			return nil, nil, err
		}
		e.Back = !now.Before(e.EndsAt)
		if e.Back {
			e.Reward = &r
		}
		if e.ClaimedAt == nil {
			c := e
			current = &c
		} else if len(history) < 5 {
			history = append(history, e)
		}
	}
	return current, history, rows.Err()
}

// GET /expeditions
func (s *Server) handleExpeditions(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	cur, hist, err := s.expeditions(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	level := s.playerLevel(r, user.ID)
	dests := make([]map[string]any, 0, len(expeditionDests))
	for _, d := range expeditionDests {
		l := int64(max(level, 1))
		dests = append(dests, map[string]any{
			"key": d.Key, "minutes": d.Minutes, "minLevel": d.MinLevel, "xp": d.XP, "locked": level < d.MinLevel,
			"fish": d.fish + d.fishPer*l, "racket": d.racket + d.rackPer*l, "rare": d.rare + d.rarePer*l, "rareFind": d.cosmetic != "",
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"destinations": dests, "current": cur, "history": hist, "level": level})
}

// POST /expeditions {dest}
func (s *Server) handleStartExpedition(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	if !s.hideoutActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "slow down")
		return
	}
	var req struct {
		Dest string `json:"dest"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	d, ok := destOf(req.Dest)
	if !ok {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "unknown destination")
		return
	}
	level := s.playerLevel(r, user.ID)
	if level < d.MinLevel {
		writeError(w, http.StatusForbidden, CodeLevelTooLow, "level too low for this trip")
		return
	}
	v, err := s.hideout.Get(ctx, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	var owns bool
	if d.cosmetic != "" {
		_ = s.store.Pool().QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM player_cosmetics WHERE user_id = $1 AND key = $2)`, user.ID, d.cosmetic).Scan(&owns)
	}
	reward := rollExpedition(d, level, v.Racket, owns)
	ends := time.Now().Add(time.Duration(d.Minutes) * time.Minute)
	if _, err := s.store.Pool().Exec(ctx, `INSERT INTO expeditions (user_id, dest, ends_at, reward, story) VALUES ($1, $2, $3, $4, $5)`,
		user.ID, d.Key, ends, reward, rand.IntN(expeditionStories)); err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23505" {
			writeError(w, http.StatusConflict, CodeExpeditionBusy, "your penguin is already away")
			return
		}
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	s.handleExpeditions(w, r)
}

// POST /expeditions/claim
func (s *Server) handleClaimExpedition(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx)
	var id string
	var ends time.Time
	var reward expeditionReward
	err = tx.QueryRow(ctx, `SELECT id, ends_at, reward FROM expeditions WHERE user_id = $1 AND claimed_at IS NULL FOR UPDATE`, user.ID).Scan(&id, &ends, &reward)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusConflict, CodeNoExpedition, "your penguin is at home")
		return
	} else if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if time.Now().Before(ends) {
		writeJSON(w, http.StatusConflict, map[string]any{"code": CodeNotBackYet, "message": "not back yet", "until": ends.UTC().Format(time.RFC3339)})
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE expeditions SET claimed_at = now(), notified = true WHERE id = $1`, id); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if err := s.hideout.AddGoods(ctx, tx, user.ID, reward.Goods); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if err := s.store.AddXP(ctx, tx, user.ID, reward.XP); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if reward.Cosmetic != nil {
		if err := grantCosmetic(ctx, tx, user.ID, *reward.Cosmetic, "expedition"); err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
	}
	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"reward": reward})
}

func (s *Server) expeditionTodo(ctx context.Context, userID string) []todoItem {
	var ends *time.Time
	err := s.store.Pool().QueryRow(ctx, `SELECT ends_at FROM expeditions WHERE user_id = $1 AND claimed_at IS NULL`, userID).Scan(&ends)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return []todoItem{{Key: todoExpeditionIdle, Href: "/play/expeditions", rank: 30}}
	case err == nil && ends != nil && !time.Now().Before(*ends):
		return []todoItem{{Key: todoExpeditionBack, Href: "/play/expeditions", rank: 90}}
	}
	return nil
}

func (s *Server) mountExpeditionRoutes(r chi.Router) {
	r.Group(func(r chi.Router) {
		r.Use(s.requireAuth)
		r.Get("/expeditions", s.handleExpeditions)
		r.Post("/expeditions", s.handleStartExpedition)
		r.Post("/expeditions/claim", s.handleClaimExpedition)
	})
}
