package httpapi

import (
	"context"
	"log"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"

	"pengu/internal/hideout"
	"pengu/internal/league"
)

// Season pass («پاس فصل»). Playing earns pass points (at most 300 a day,
// plus 15 for every night fight); every 100 opens a tier, 30 tiers a
// season. The free track pays fish, goods and a few cosmetics. The gold
// track («پاس طلایی») costs 300 coins once per season, paid through the
// ledger, and pays cosmetics only: no fish, no goods, no power.

const (
	passTiers       = 30
	passPerTier     = 100
	passDailyCap    = 300
	passNightPoints = 15
	passPrice       = 300 // coins, cash or voucher
)

// passPoints per game event (see onGameEvent).
var passPoints = map[string]int{
	"street_fought": 4, "job_done": 2, eventRaided: 5, eventScouted: 1, eventBuildStarted: 5,
	eventResearched: 5, eventTraded: 2, "mission_claimed": 10, "streak_claimed": 10, "family_helped": 3,
	"bounty_placed": 2, "shared": 2, "tutorial_done": 20, "mentor_claimed": 5,
}

type passReward struct {
	Fish     int              `json:"fish,omitempty"`
	Goods    map[string]int64 `json:"goods,omitempty"`
	Cosmetic string           `json:"cosmetic,omitempty"`
}

type passTier struct {
	Tier    int         `json:"tier"`
	Free    passReward  `json:"free"`
	Premium *passReward `json:"premium,omitempty"`
}

func passTrack() []passTier {
	out := make([]passTier, 0, passTiers)
	premium := map[int]string{5: "color_pass", 12: "frame_pass", 20: "color_pass_gold", 30: "frame_pass_gold"}
	for t := 1; t <= passTiers; t++ {
		r := passReward{Fish: 40 + 10*t}
		switch t {
		case 5:
			r.Goods = map[string]int64{hideout.Ice: 30}
		case 10:
			r.Cosmetic = "color_gold"
		case 15:
			r.Goods = map[string]int64{hideout.Pearls: 10}
		case 20:
			r.Cosmetic = "frame_season"
		case 25:
			r.Goods = map[string]int64{hideout.Contraband: 15}
		case 30:
			r.Fish = 1000
		}
		pt := passTier{Tier: t, Free: r}
		if c, ok := premium[t]; ok {
			pt.Premium = &passReward{Cosmetic: c}
		}
		out = append(out, pt)
	}
	return out
}

// addPassPoints records pass points for an event, under the daily cap.
func (s *Server) addPassPoints(ctx context.Context, userID, event string) {
	pts := passPoints[event]
	if pts == 0 {
		return
	}
	day := s.gameDay(time.Now())
	if _, err := s.store.Pool().Exec(ctx, `
		INSERT INTO season_pass_points (user_id, season, day, points) VALUES ($1, $2, $3::date, LEAST($4::int, $5::int))
		ON CONFLICT (user_id, season, day) DO UPDATE SET points = LEAST($5::int, season_pass_points.points + EXCLUDED.points)`,
		userID, league.SeasonOf(day), day, pts, passDailyCap); err != nil {
		log.Printf("pass: add points for %s: %v", userID, err)
	}
}

type passState struct {
	Season         int
	Points         int
	Tier           int
	Premium        bool
	ClaimedFree    int
	ClaimedPremium int
}

func (s *Server) passState(ctx context.Context, userID string) passState {
	day := s.gameDay(time.Now())
	season := league.SeasonOf(day)
	first, last := league.SeasonBounds(season)
	st := passState{Season: season}
	var stored, nights int
	_ = s.store.Pool().QueryRow(ctx, `SELECT COALESCE(sum(points), 0)::int FROM season_pass_points WHERE user_id = $1 AND season = $2`, userID, season).Scan(&stored)
	_ = s.store.Pool().QueryRow(ctx, `SELECT count(*) FROM fight_players fp JOIN fights f ON f.id = fp.fight_id
		WHERE fp.user_id = $1 AND fp.result IS NOT NULL AND f.night BETWEEN $2::date AND $3::date`,
		userID, first.Format("2006-01-02"), last.Format("2006-01-02")).Scan(&nights)
	_ = s.store.Pool().QueryRow(ctx, `SELECT premium, claimed_free, claimed_premium FROM season_pass WHERE user_id = $1 AND season = $2`,
		userID, season).Scan(&st.Premium, &st.ClaimedFree, &st.ClaimedPremium)
	st.Points = stored + passNightPoints*nights
	st.Tier = min(passTiers, st.Points/passPerTier)
	return st
}

// GET /pass
func (s *Server) handlePass(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	st := s.passState(r.Context(), user.ID)
	_, last := league.SeasonBounds(st.Season)
	var today int
	_ = s.store.Pool().QueryRow(r.Context(), `SELECT COALESCE(points, 0) FROM season_pass_points WHERE user_id = $1 AND day = $2::date`,
		user.ID, s.gameDay(time.Now())).Scan(&today)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{
		"season": st.Season, "endsOn": last.Format("2006-01-02"), "points": st.Points, "tier": st.Tier,
		"perTier": passPerTier, "maxTier": passTiers, "premium": st.Premium, "price": passPrice,
		"claimedFree": st.ClaimedFree, "claimedPremium": st.ClaimedPremium,
		"todayPoints": today, "dailyCap": passDailyCap, "nightPoints": passNightPoints, "earn": passPoints,
		"tiers": passTrack(),
	})
}

// POST /pass/claim: every reached tier not yet claimed, on both tracks.
func (s *Server) handlePassClaim(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	if s.familyLimited(w, user.ID) {
		return
	}
	st := s.passState(ctx, user.ID)
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	var free, prem int
	var premium bool
	if err := tx.QueryRow(ctx, `INSERT INTO season_pass (user_id, season) VALUES ($1, $2)
		ON CONFLICT (user_id, season) DO UPDATE SET season = EXCLUDED.season
		RETURNING claimed_free, claimed_premium, premium`, user.ID, st.Season).Scan(&free, &prem, &premium); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	pay := map[string]int64{}
	cosmetics := []string{}
	track := passTrack()
	for _, t := range track {
		if t.Tier > st.Tier {
			break
		}
		if t.Tier > free {
			if t.Free.Fish > 0 {
				pay[hideout.Fish] += int64(t.Free.Fish)
			}
			for k, v := range t.Free.Goods {
				pay[k] += v
			}
			if t.Free.Cosmetic != "" {
				cosmetics = append(cosmetics, t.Free.Cosmetic)
			}
		}
		if premium && t.Tier > prem && t.Premium != nil && t.Premium.Cosmetic != "" {
			cosmetics = append(cosmetics, t.Premium.Cosmetic)
		}
	}
	newPrem := prem
	if premium {
		newPrem = st.Tier
	}
	if st.Tier <= free && newPrem == prem {
		writeError(w, http.StatusConflict, CodeAlreadyClaimed, "nothing to claim")
		return
	}
	if len(pay) > 0 {
		if err := s.hideout.AddGoods(ctx, tx, user.ID, pay); err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
	}
	for _, c := range cosmetics {
		if err := grantCosmetic(ctx, tx, user.ID, c, "pass"); err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE season_pass SET claimed_free = GREATEST(claimed_free, $3), claimed_premium = GREATEST(claimed_premium, $4)
		WHERE user_id = $1 AND season = $2`, user.ID, st.Season, st.Tier, newPrem); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"goods": pay, "cosmetics": cosmetics, "tier": st.Tier})
}

type passBuyRequest struct {
	Currency string `json:"currency"`
}

// POST /pass/premium: buy this season's gold track with coins (ledger).
func (s *Server) handlePassPremium(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	key, ok := requireIdempotencyKey(w, r)
	if !ok {
		return
	}
	var req passBuyRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	season := league.SeasonOf(s.gameDay(time.Now()))
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	var premium bool
	if err := tx.QueryRow(ctx, `INSERT INTO season_pass (user_id, season) VALUES ($1, $2)
		ON CONFLICT (user_id, season) DO UPDATE SET season = EXCLUDED.season RETURNING premium`, user.ID, season).Scan(&premium); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if premium {
		writeError(w, http.StatusConflict, CodeAlreadyOwned, "you already have this season's gold pass")
		return
	}
	if _, err := s.spendCoins(ctx, tx, user.ID, req.Currency, passPrice, "pass:"+user.ID+":"+key, "season_pass",
		map[string]any{"season": season, "currency": req.Currency}); err != nil {
		writeSpendError(w, err)
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE season_pass SET premium = true, premium_at = now(), premium_currency = $3 WHERE user_id = $1 AND season = $2`,
		user.ID, season, req.Currency); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"season": season, "premium": true})
}

// passTodo: reached tiers waiting to be claimed.
func (s *Server) passTodo(ctx context.Context, userID string) []todoItem {
	st := s.passState(ctx, userID)
	n := st.Tier - st.ClaimedFree
	if st.Premium {
		n = max(n, st.Tier-st.ClaimedPremium)
	}
	if n <= 0 {
		return nil
	}
	return []todoItem{{Key: todoPass, Href: "/pass", Count: n, rank: 28}}
}

func (s *Server) mountPassRoutes(r chi.Router) {
	r.Group(func(r chi.Router) {
		r.Use(s.requireAuth)
		r.Get("/pass", s.handlePass)
		r.Post("/pass/claim", s.handlePassClaim)
		r.Post("/pass/premium", s.handlePassPremium)
	})
}
