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

// Daily free chest («صندوق روزانه»): one free chest every game day. It
// holds fish, goods, a little XP and, rarely, a look (frame or name
// colour). Never coins, never fight power, and it is never sold.

// chestCosmetics are the looks only a chest can give.
var chestCosmetics = []string{"frame_chest", "color_mint"}

type chestReward struct {
	Rarity   string           `json:"rarity"` // common, good, rare, legend
	Goods    map[string]int64 `json:"goods"`
	XP       int              `json:"xp"`
	Cosmetic *string          `json:"cosmetic"`
}

// CodeChestOpened: today's chest is already open.
const CodeChestOpened = "CHEST_OPENED"

// rollChest picks the reward. Bigger players get bigger chests so it
// stays worth opening.
func rollChest(level int, racket string, owned map[string]bool, roll func(int) int) chestReward {
	l := int64(max(level, 1))
	r := chestReward{Goods: map[string]int64{}, XP: 3}
	switch n := roll(100); {
	case n < 55:
		r.Rarity = "common"
		r.Goods[hideout.Fish] = (150 + 25*l) * int64(100+roll(101)) / 100
	case n < 85:
		r.Rarity = "good"
		r.Goods[hideout.Fish] = 50 + 10*l
		r.Goods[racket] = 30 + 8*l
	case n < 97:
		r.Rarity = "rare"
		rare := []string{hideout.Ice, hideout.Pearls, hideout.Contraband, hideout.Arms}[roll(4)]
		r.Goods[hideout.Fish] = 100 + 15*l
		r.Goods[rare] += 15 + 4*l
		r.XP = 8
	default:
		r.Rarity = "legend"
		for _, k := range chestCosmetics {
			if !owned[k] {
				k := k
				r.Cosmetic = &k
				break
			}
		}
		r.Goods[hideout.Fish] = 300 + 50*l
		if r.Cosmetic == nil { // every look owned already: three times the fish instead
			r.Goods[hideout.Fish] *= 3
		}
		r.XP = 15
	}
	return r
}

func (s *Server) chestOpenedAt(ctx context.Context, userID string) (*chestReward, error) {
	var r chestReward
	err := s.store.Pool().QueryRow(ctx, `SELECT reward FROM player_chests WHERE user_id = $1 AND day = $2::date`, userID, s.gameDay(time.Now())).Scan(&r)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return &r, err
}

// nextGameDay is when the next chest is ready.
func (s *Server) nextGameDay(now time.Time) time.Time {
	l := now.In(s.gameTimezone())
	return time.Date(l.Year(), l.Month(), l.Day()+1, 0, 0, 0, 0, l.Location())
}

// GET /chest
func (s *Server) handleChest(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	opened, err := s.chestOpenedAt(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ready": opened == nil, "today": opened, "nextAt": s.nextGameDay(time.Now()),
	})
}

// POST /chest/open
func (s *Server) handleChestOpen(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	if !s.hideoutActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "slow down")
		return
	}
	v, err := s.hideout.Get(ctx, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	owned := map[string]bool{}
	if rows, err := s.store.Pool().Query(ctx, `SELECT key FROM player_cosmetics WHERE user_id = $1`, user.ID); err == nil {
		for rows.Next() {
			var k string
			if rows.Scan(&k) == nil {
				owned[k] = true
			}
		}
		rows.Close()
	}
	reward := rollChest(s.playerLevel(r, user.ID), v.Racket, owned, rand.IntN)

	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `INSERT INTO player_chests (user_id, day, reward) VALUES ($1, $2::date, $3)`, user.ID, s.gameDay(time.Now()), reward); err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23505" {
			writeError(w, http.StatusConflict, CodeChestOpened, "today's chest is already open")
			return
		}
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
		if err := grantCosmetic(ctx, tx, user.ID, *reward.Cosmetic, "chest"); err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
	}
	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"reward": reward, "nextAt": s.nextGameDay(time.Now())})
}

func (s *Server) chestTodo(ctx context.Context, userID string) []todoItem {
	if r, err := s.chestOpenedAt(ctx, userID); err == nil && r == nil {
		return []todoItem{{Key: todoChest, Href: "/play/chest", rank: 95}}
	}
	return nil
}

func (s *Server) mountChestRoutes(r chi.Router) {
	r.Group(func(r chi.Router) {
		r.Use(s.requireAuth)
		r.Get("/chest", s.handleChest)
		r.Post("/chest/open", s.handleChestOpen)
	})
}
