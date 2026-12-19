package httpapi

import (
	"context"
	"log"
	"net/http"
	"sync"
	"time"
)

// Player analytics: which game days each player used the API (for D1/D7/D30
// retention) and the first time each player reached a funnel step. Both are
// written at most once per player per day/step, so the cost stays small even
// with tens of thousands of players.

// activityTracker remembers who was already recorded today so a busy player
// costs one INSERT a day, not one per request.
type activityTracker struct {
	mu   sync.Mutex
	day  string
	seen map[string]struct{}
}

func (a *activityTracker) firstToday(userID, day string) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.day != day || a.seen == nil {
		a.day, a.seen = day, make(map[string]struct{})
	}
	if _, ok := a.seen[userID]; ok {
		return false
	}
	a.seen[userID] = struct{}{}
	return true
}

func (a *activityTracker) forget(userID string) {
	a.mu.Lock()
	delete(a.seen, userID)
	a.mu.Unlock()
}

// markActive records that the player used the game today (game time).
// It never blocks the request; a failed insert is retried on a later request.
func (s *Server) markActive(userID string) {
	day := s.gameDay(time.Now())
	if !s.activity.firstToday(userID, day) {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		tag, err := s.store.Pool().Exec(ctx,
			`INSERT INTO player_days (user_id, day) VALUES ($1, $2) ON CONFLICT DO NOTHING`, userID, day)
		if err != nil {
			s.activity.forget(userID)
			log.Printf("analytics: mark active %s: %v", userID, err)
			return
		}
		if tag.RowsAffected() == 1 {
			s.comebackGift(ctx, userID, day)
		}
	}()
}

// funnelStep records the first time a player reached a step. Later calls
// for the same step change nothing.
func (s *Server) funnelStep(ctx context.Context, userID, step string) {
	if _, err := s.store.Pool().Exec(context.WithoutCancel(ctx),
		`INSERT INTO funnel_steps (user_id, step) VALUES ($1, $2) ON CONFLICT DO NOTHING`, userID, step); err != nil {
		log.Printf("analytics: funnel %s for %s: %v", step, userID, err)
	}
}

// FunnelOrder is the order the admin funnel shows. Steps come from player
// actions (onGameEvent) and from existing tables (signup, first night fight).
var FunnelOrder = []string{
	"signup", "build_started", "street_fought", "tutorial_done", "mentor_claimed",
	"researched", "crew_changed", "traded", "first_night_fight", "family_joined",
}

type retentionPoint struct {
	Day     int     `json:"day"`
	Cohort  int64   `json:"cohort"`
	Back    int64   `json:"back"`
	Percent float64 `json:"percent"`
}

type cohortRow struct {
	Date   string  `json:"date"`
	Signed int64   `json:"signed"`
	D1     float64 `json:"d1Pct"`
	D7     float64 `json:"d7Pct"`
}

// retention returns D1/D7/D30 over signup cohorts of the last 60 days that
// are old enough to be measured, plus the last 14 daily cohorts.
func (s *Server) retention(ctx context.Context) ([]retentionPoint, []cohortRow) {
	loc := s.cfg.GameTimezone
	if loc == "" {
		loc = "UTC"
	}
	today := s.gameDay(time.Now())
	var points []retentionPoint
	for _, n := range []int{1, 7, 30} {
		var cohort, back int64
		_ = s.store.Pool().QueryRow(ctx, `
			WITH c AS (
				SELECT id, (created_at AT TIME ZONE $1)::date AS d FROM users
				WHERE (created_at AT TIME ZONE $1)::date BETWEEN $2::date - 60 AND $2::date - $3::int
			)
			SELECT count(*), count(*) FILTER (WHERE EXISTS (
				SELECT 1 FROM player_days p WHERE p.user_id = c.id AND p.day = c.d + $3::int))
			FROM c`, loc, today, n).Scan(&cohort, &back)
		points = append(points, retentionPoint{Day: n, Cohort: cohort, Back: back, Percent: pct(back, cohort)})
	}
	rows, err := s.store.Pool().Query(ctx, `
		WITH c AS (
			SELECT id, (created_at AT TIME ZONE $1)::date AS d FROM users
			WHERE (created_at AT TIME ZONE $1)::date >= $2::date - 14
		)
		SELECT to_char(d, 'YYYY-MM-DD'), count(*),
			count(*) FILTER (WHERE EXISTS (SELECT 1 FROM player_days p WHERE p.user_id = c.id AND p.day = c.d + 1)),
			count(*) FILTER (WHERE EXISTS (SELECT 1 FROM player_days p WHERE p.user_id = c.id AND p.day = c.d + 7))
		FROM c GROUP BY d ORDER BY d DESC`, loc, today)
	var cohorts []cohortRow
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var c cohortRow
			var d1, d7 int64
			if rows.Scan(&c.Date, &c.Signed, &d1, &d7) == nil {
				c.D1, c.D7 = pct(d1, c.Signed), pct(d7, c.Signed)
				cohorts = append(cohorts, c)
			}
		}
	}
	return points, cohorts
}

type funnelRow struct {
	Stage string `json:"stage"`
	Users int64  `json:"users"`
}

// funnel counts how many players ever reached each step.
func (s *Server) funnel(ctx context.Context) []funnelRow {
	counts := map[string]int64{}
	rows, err := s.store.Pool().Query(ctx, `SELECT step, count(*) FROM funnel_steps GROUP BY step`)
	if err == nil {
		for rows.Next() {
			var k string
			var n int64
			if rows.Scan(&k, &n) == nil {
				counts[k] = n
			}
		}
		rows.Close()
	}
	var signed, night int64
	_ = s.store.Pool().QueryRow(ctx, `SELECT count(*) FROM users`).Scan(&signed)
	_ = s.store.Pool().QueryRow(ctx, `SELECT count(DISTINCT fp.user_id) FROM fight_players fp`).Scan(&night)
	counts["signup"], counts["first_night_fight"] = signed, night
	out := make([]funnelRow, 0, len(FunnelOrder))
	for _, k := range FunnelOrder {
		out = append(out, funnelRow{Stage: k, Users: counts[k]})
	}
	return out
}

func pct(a, b int64) float64 {
	if b == 0 {
		return 0
	}
	return float64(int64(float64(a)*1000/float64(b))) / 10
}

// handleAdminRetention implements GET /admin/v1/analytics/retention.
func (s *Server) handleAdminRetention(w http.ResponseWriter, r *http.Request) {
	points, cohorts := s.retention(r.Context())
	if cohorts == nil {
		cohorts = []cohortRow{}
	}
	var dau, wau, mau int64
	today := s.gameDay(time.Now())
	_ = s.store.Pool().QueryRow(r.Context(), `
		SELECT count(DISTINCT user_id) FILTER (WHERE day = $1::date),
		       count(DISTINCT user_id) FILTER (WHERE day > $1::date - 7),
		       count(DISTINCT user_id) FILTER (WHERE day > $1::date - 30)
		FROM player_days WHERE day > $1::date - 30`, today).Scan(&dau, &wau, &mau)
	writeJSON(w, http.StatusOK, map[string]any{
		"dau": dau, "wau": wau, "mau": mau, "retention": points, "cohorts": cohorts, "funnel": s.funnel(r.Context()),
	})
}

func funnelAny(rows []funnelRow) []any {
	out := make([]any, len(rows))
	for i, r := range rows {
		out[i] = map[string]any{"stage": r.Stage, "users": r.Users}
	}
	return out
}
