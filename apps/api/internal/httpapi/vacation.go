package httpapi

import (
	"context"
	"log"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"

	"pengu/internal/hideout"
	"pengu/internal/social"
)

// Vacation mode («مرخصی») and the comeback gift («هدیه‌ی برگشت»).
//
// Vacation: 2 to 14 days. While it lasts, every hideout of the player is
// shielded from raids, the player sits out the night fights (no stake is
// locked), streak days are not missed, and the player may not raid or spy
// either. It can be ended early; a new one can start 7 days after the last
// one ended.
//
// Comeback gift: the first visit after 3 or more days away (not counting a
// vacation) brings fish, at most once every 14 days.

const (
	vacationMinDays  = 2
	vacationMaxDays  = 14
	vacationCooldown = 7 * 24 * time.Hour
	comebackMinAway  = 3
	comebackEvery    = 14
)

// Codes for vacation.
const (
	CodeOnVacation    = "ON_VACATION"
	CodeVacationWait  = "VACATION_COOLDOWN"
	CodeNotOnVacation = "NOT_ON_VACATION"
)

type vacationRow struct {
	StartsAt time.Time
	EndsAt   time.Time
	EndedAt  *time.Time
}

func (s *Server) vacation(ctx context.Context, userID string) *vacationRow {
	var v vacationRow
	if err := s.store.Pool().QueryRow(ctx, `SELECT starts_at, ends_at, ended_at FROM player_vacations WHERE user_id = $1`, userID).
		Scan(&v.StartsAt, &v.EndsAt, &v.EndedAt); err != nil {
		return nil
	}
	return &v
}

func (v *vacationRow) active(now time.Time) bool {
	return v != nil && v.EndedAt == nil && !now.Before(v.StartsAt) && now.Before(v.EndsAt)
}

func (v *vacationRow) nextAllowed() time.Time {
	end := v.EndsAt
	if v.EndedAt != nil && v.EndedAt.Before(end) {
		end = *v.EndedAt
	}
	return end.Add(vacationCooldown)
}

// onVacation is true while the player's vacation lasts.
func (s *Server) onVacation(ctx context.Context, userID string) bool {
	return s.vacation(ctx, userID).active(time.Now())
}

func (s *Server) vacationState(ctx context.Context, userID string) map[string]any {
	now := time.Now()
	v := s.vacation(ctx, userID)
	out := map[string]any{"active": false, "minDays": vacationMinDays, "maxDays": vacationMaxDays, "endsAt": nil, "nextAllowedAt": nil}
	if v.active(now) {
		out["active"], out["startsAt"], out["endsAt"] = true, v.StartsAt, v.EndsAt
	} else if v != nil && v.nextAllowed().After(now) {
		out["nextAllowedAt"] = v.nextAllowed()
	}
	return out
}

// GET /vacation
func (s *Server) handleVacation(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.vacationState(r.Context(), UserFromContext(r.Context()).ID))
}

// POST /vacation {days}
func (s *Server) handleStartVacation(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	var req struct {
		Days int `json:"days"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.Days < vacationMinDays || req.Days > vacationMaxDays {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "days must be 2 to 14")
		return
	}
	now := time.Now()
	v := s.vacation(ctx, user.ID)
	if v.active(now) {
		writeError(w, http.StatusConflict, CodeOnVacation, "already on vacation")
		return
	}
	if v != nil && v.nextAllowed().After(now) {
		writeJSON(w, http.StatusConflict, map[string]any{"code": CodeVacationWait, "message": "a new vacation can start later", "until": v.nextAllowed().UTC().Format(time.RFC3339)})
		return
	}
	ends := now.Add(time.Duration(req.Days) * 24 * time.Hour)
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `INSERT INTO player_vacations (user_id, starts_at, ends_at) VALUES ($1, $2, $3)
		ON CONFLICT (user_id) DO UPDATE SET starts_at = $2, ends_at = $3, ended_at = NULL`, user.ID, now, ends); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE hideouts SET shield_until = greatest(COALESCE(shield_until, $2), $2) WHERE user_id = $1`, user.ID, ends); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, s.vacationState(ctx, user.ID))
}

// POST /vacation/end
func (s *Server) handleEndVacation(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	v := s.vacation(ctx, user.ID)
	if !v.active(time.Now()) {
		writeError(w, http.StatusConflict, CodeNotOnVacation, "not on vacation")
		return
	}
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `UPDATE player_vacations SET ended_at = now() WHERE user_id = $1`, user.ID); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	// Only the vacation's own shield is lifted.
	if _, err := tx.Exec(ctx, `UPDATE hideouts SET shield_until = now() WHERE user_id = $1 AND shield_until = $2`, user.ID, v.EndsAt); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, s.vacationState(ctx, user.ID))
}

// comebackGift runs on the first visit of a game day. Days on vacation do
// not count as away.
func (s *Server) comebackGift(ctx context.Context, userID, today string) {
	var away int
	if err := s.store.Pool().QueryRow(ctx, `
		SELECT $2::date - max(day) - 1 FROM player_days WHERE user_id = $1 AND day < $2::date`, userID, today).Scan(&away); err != nil || away < comebackMinAway {
		return
	}
	var vacationDays int
	_ = s.store.Pool().QueryRow(ctx, `
		SELECT COALESCE(greatest(0, least($2::date - 1, COALESCE(ended_at, ends_at)::date) - greatest($2::date - $3::int, starts_at::date) + 1), 0)
		  FROM player_vacations WHERE user_id = $1`, userID, today, away).Scan(&vacationDays)
	away -= vacationDays
	if away < comebackMinAway {
		return
	}
	fish := 200 + 100*min(away, 10)
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		return
	}
	defer tx.Rollback(ctx)
	tag, err := tx.Exec(ctx, `INSERT INTO comeback_gifts (user_id, day, days_away, fish)
		SELECT $1, $2::date, $3, $4 WHERE NOT EXISTS (SELECT 1 FROM comeback_gifts WHERE user_id = $1 AND day > $2::date - $5::int)`,
		userID, today, away, fish, comebackEvery)
	if err != nil || tag.RowsAffected() == 0 {
		return
	}
	if err := s.hideout.AddGoods(ctx, tx, userID, map[string]int64{hideout.Fish: int64(fish)}); err != nil {
		log.Printf("comeback gift %s: %v", userID, err)
		return
	}
	if err := social.Notify(ctx, tx, userID, "comeback_gift", map[string]any{"fish": fish, "days": away}); err != nil {
		return
	}
	if err := tx.Commit(ctx); err != nil {
		log.Printf("comeback gift %s: %v", userID, err)
	}
}

func (s *Server) mountVacationRoutes(r chi.Router) {
	r.Group(func(r chi.Router) {
		r.Use(s.requireAuth)
		r.Get("/vacation", s.handleVacation)
		r.Post("/vacation", s.handleStartVacation)
		r.Post("/vacation/end", s.handleEndVacation)
	})
}
