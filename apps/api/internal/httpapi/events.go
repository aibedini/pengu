package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"pengu/internal/hideout"
)

// Timed events («رویداد»). An admin schedules them (weekends, holidays)
// from the console; every change is audited. While an event runs, one
// activity pays more fish (the multiplier) and scores event points. When
// it ends, everyone at or over the goal can claim a cosmetic frame and
// some fish, and the top 10 get more. Never coins, never fight power.

// Event kinds: which activity the event boosts.
const (
	EventStreetFish = "street_fish" // street fights
	EventJobFish    = "job_fish"    // crime jobs
	EventHeistLoot  = "heist_loot"  // family heists
	EventBountyHunt = "bounty_hunt" // bounty hunts
)

const (
	eventGoalFish  = 200
	eventTopFish   = 500
	eventTopN      = 10
	eventClaimDays = 14
	eventGoalFrame = "frame_event"
	eventTopColor  = "color_rose"
)

var eventKinds = map[string]bool{EventStreetFish: true, EventJobFish: true, EventHeistLoot: true, EventBountyHunt: true}

// eventMult is the fish multiplier (percent) for an activity right now:
// the highest of the running events of that kind, 100 when none runs.
func (s *Server) eventMult(ctx context.Context, kind string) int {
	var m int
	if err := s.store.Pool().QueryRow(ctx, `SELECT COALESCE(max(multiplier), 100) FROM game_events
		WHERE kind = $1 AND cancelled_at IS NULL AND starts_at <= now() AND ends_at > now()`, kind).Scan(&m); err != nil || m < 100 {
		return 100
	}
	return m
}

// boosted applies the event multiplier of a kind to an amount of fish.
func (s *Server) boosted(ctx context.Context, kind string, fish int) int {
	return fish * s.eventMult(ctx, kind) / 100
}

// streetEventPoints: a street win scores 3, a draw 2, a loss 1.
func streetEventPoints(result string) int {
	switch result {
	case "WIN":
		return 3
	case "DRAW":
		return 2
	}
	return 1
}

// addEventPoints scores points in every running event of a kind; best effort.
func (s *Server) addEventPoints(ctx context.Context, userID, kind string, points int) {
	if points <= 0 {
		return
	}
	_, _ = s.store.Pool().Exec(ctx, `
		INSERT INTO event_scores (event_id, user_id, points)
		SELECT id, $2, $3 FROM game_events
		 WHERE kind = $1 AND cancelled_at IS NULL AND starts_at <= now() AND ends_at > now()
		ON CONFLICT (event_id, user_id) DO UPDATE SET points = event_scores.points + EXCLUDED.points, updated_at = now()`,
		kind, userID, points)
}

type eventDTO struct {
	ID         string     `json:"id"`
	Kind       string     `json:"kind"`
	Title      string     `json:"title"`
	Multiplier int        `json:"multiplier"`
	Goal       int        `json:"goal"`
	StartsAt   time.Time  `json:"startsAt"`
	EndsAt     time.Time  `json:"endsAt"`
	State      string     `json:"state"` // UPCOMING, RUNNING, ENDED
	Points     int        `json:"points"`
	Rank       int        `json:"rank"` // 0 when no points
	Players    int        `json:"players"`
	ClaimedAt  *time.Time `json:"claimedAt"`
	CanClaim   bool       `json:"canClaim"`
}

const eventSelect = `
	SELECT e.id::text, e.kind, e.title, e.multiplier, e.goal, e.starts_at, e.ends_at,
	       COALESCE(me.points, 0), me.claimed_at,
	       CASE WHEN me.points IS NULL THEN 0 ELSE (SELECT count(*) + 1 FROM event_scores o WHERE o.event_id = e.id
	            AND (o.points > me.points OR (o.points = me.points AND o.updated_at < me.updated_at))) END,
	       (SELECT count(*) FROM event_scores o WHERE o.event_id = e.id)
	  FROM game_events e LEFT JOIN event_scores me ON me.event_id = e.id AND me.user_id = $1`

func scanEvent(rows pgx.Rows, now time.Time) (eventDTO, error) {
	var e eventDTO
	err := rows.Scan(&e.ID, &e.Kind, &e.Title, &e.Multiplier, &e.Goal, &e.StartsAt, &e.EndsAt, &e.Points, &e.ClaimedAt, &e.Rank, &e.Players)
	switch {
	case now.Before(e.StartsAt):
		e.State = "UPCOMING"
	case now.Before(e.EndsAt):
		e.State = "RUNNING"
	default:
		e.State = "ENDED"
	}
	e.CanClaim = e.State == "ENDED" && e.ClaimedAt == nil && e.Points >= e.Goal && now.Before(e.EndsAt.AddDate(0, 0, eventClaimDays))
	return e, err
}

// GET /events: running, upcoming (7 days) and recently ended (14 days).
func (s *Server) handleEvents(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	now := time.Now()
	rows, err := s.store.Pool().Query(r.Context(), eventSelect+`
		 WHERE e.cancelled_at IS NULL AND e.starts_at < now() + interval '7 days' AND e.ends_at > now() - interval '14 days'
		 ORDER BY e.starts_at`, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer rows.Close()
	out := []eventDTO{}
	for rows.Next() {
		e, err := scanEvent(rows, now)
		if err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
		out = append(out, e)
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{
		"events":  out,
		"rewards": map[string]any{"goalFish": eventGoalFish, "goalCosmetic": eventGoalFrame, "topN": eventTopN, "topFish": eventTopFish, "topCosmetic": eventTopColor},
	})
}

// GET /events/{id}/top: the 20 best.
func (s *Server) handleEventTop(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !isUUID(id) {
		writeError(w, http.StatusNotFound, CodeNotFound, "no such event")
		return
	}
	rows, err := s.store.Pool().Query(r.Context(), `SELECT u.username::text, sc.points FROM event_scores sc JOIN users u ON u.id = sc.user_id
		WHERE sc.event_id = $1 ORDER BY sc.points DESC, sc.updated_at LIMIT 20`, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer rows.Close()
	type row struct {
		Username string `json:"username"`
		Points   int    `json:"points"`
	}
	out := []row{}
	for rows.Next() {
		var x row
		if rows.Scan(&x.Username, &x.Points) == nil {
			out = append(out, x)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"top": out})
}

// POST /events/{id}/claim: the end-of-event reward, once.
func (s *Server) handleEventClaim(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	id := chi.URLParam(r, "id")
	if !isUUID(id) {
		writeError(w, http.StatusNotFound, CodeNotFound, "no such event")
		return
	}
	if s.familyLimited(w, user.ID) {
		return
	}
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	var goal, points, rank int
	var ends time.Time
	var claimed *time.Time
	err = tx.QueryRow(ctx, `SELECT e.goal, e.ends_at, sc.points, sc.claimed_at,
		(SELECT count(*) + 1 FROM event_scores o WHERE o.event_id = e.id AND (o.points > sc.points OR (o.points = sc.points AND o.updated_at < sc.updated_at)))
		FROM game_events e JOIN event_scores sc ON sc.event_id = e.id AND sc.user_id = $2
		WHERE e.id = $1 AND e.cancelled_at IS NULL FOR UPDATE OF sc`, id, user.ID).Scan(&goal, &ends, &points, &claimed, &rank)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, CodeNotFound, "you did not take part")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	now := time.Now()
	switch {
	case now.Before(ends):
		writeError(w, http.StatusConflict, CodeRequirementNotMet, "the event has not ended")
		return
	case claimed != nil:
		writeError(w, http.StatusConflict, CodeAlreadyClaimed, "already claimed")
		return
	case points < goal || now.After(ends.AddDate(0, 0, eventClaimDays)):
		writeError(w, http.StatusConflict, CodeRequirementNotMet, "goal not reached")
		return
	}
	fish := eventGoalFish
	cosmetics := []string{eventGoalFrame}
	if rank <= eventTopN {
		fish += eventTopFish
		cosmetics = append(cosmetics, eventTopColor)
	}
	for _, c := range cosmetics {
		if err := grantCosmetic(ctx, tx, user.ID, c, "event"); err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
	}
	if err := s.hideout.AddGoods(ctx, tx, user.ID, map[string]int64{hideout.Fish: int64(fish)}); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if _, err := tx.Exec(ctx, `UPDATE event_scores SET claimed_at = now() WHERE event_id = $1 AND user_id = $2`, id, user.ID); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"fish": fish, "cosmetics": cosmetics, "rank": rank})
}

// eventTodo: a running event, or an event reward to claim.
func (s *Server) eventTodo(ctx context.Context, userID string) []todoItem {
	var running, claim int
	_ = s.store.Pool().QueryRow(ctx, `SELECT
		(SELECT count(*) FROM game_events WHERE cancelled_at IS NULL AND starts_at <= now() AND ends_at > now()),
		(SELECT count(*) FROM game_events e JOIN event_scores sc ON sc.event_id = e.id AND sc.user_id = $1
		  WHERE e.cancelled_at IS NULL AND e.ends_at <= now() AND e.ends_at > now() - interval '14 days'
		    AND sc.claimed_at IS NULL AND sc.points >= e.goal)`, userID).Scan(&running, &claim)
	var out []todoItem
	if claim > 0 {
		out = append(out, todoItem{Key: todoEventClaim, Href: "/events", Count: claim, Urgent: true, rank: 22})
	}
	if running > 0 {
		out = append(out, todoItem{Key: todoEvent, Href: "/events", Count: running, rank: 40})
	}
	return out
}

func (s *Server) mountEventRoutes(r chi.Router) {
	r.Group(func(r chi.Router) {
		r.Use(s.requireAuth)
		r.Get("/events", s.handleEvents)
		r.Get("/events/{id}/top", s.handleEventTop)
		r.Post("/events/{id}/claim", s.handleEventClaim)
	})
}

// --- Admin: the event scheduler ---

// GET /admin/v1/events
func (s *Server) handleAdminEvents(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('id', e.id, 'kind', e.kind, 'title', e.title,
		'multiplier', e.multiplier, 'goal', e.goal, 'startsAt', e.starts_at, 'endsAt', e.ends_at, 'cancelledAt', e.cancelled_at,
		'createdAt', e.created_at, 'players', (SELECT count(*) FROM event_scores sc WHERE sc.event_id = e.id),
		'claimed', (SELECT count(*) FROM event_scores sc WHERE sc.event_id = e.id AND sc.claimed_at IS NOT NULL))
		FROM game_events e ORDER BY e.starts_at DESC LIMIT 200`)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	items, err := scanJSONRows(rows)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, items)
}

type adminEventRequest struct {
	Kind       string    `json:"kind"`
	Title      string    `json:"title"`
	Multiplier int       `json:"multiplier"`
	Goal       int       `json:"goal"`
	StartsAt   time.Time `json:"startsAt"`
	EndsAt     time.Time `json:"endsAt"`
	Reason     string    `json:"reason"`
	Reference  string    `json:"reference"`
}

// POST /admin/v1/events: schedule an event (audited).
func (s *Server) handleAdminCreateEvent(w http.ResponseWriter, r *http.Request) {
	var req adminEventRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	p := sensitivePayload{req.Reason, req.Reference}
	if !requireReason(w, p) {
		return
	}
	req.Title = strings.TrimSpace(req.Title)
	switch {
	case !eventKinds[req.Kind]:
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "kind must be street_fish, job_fish, heist_loot or bounty_hunt")
		return
	case len([]rune(req.Title)) < 3 || len([]rune(req.Title)) > 80:
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "title must be 3-80 characters")
		return
	case req.Multiplier < 100 || req.Multiplier > 300:
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "multiplier must be 100-300 (percent)")
		return
	case req.Goal < 1 || req.Goal > 10000:
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "goal must be 1-10000 points")
		return
	case !req.EndsAt.After(req.StartsAt) || req.EndsAt.Sub(req.StartsAt) > 14*24*time.Hour:
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "an event lasts up to 14 days and must end after it starts")
		return
	case req.EndsAt.Before(time.Now()):
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "the event would already be over")
		return
	}
	session := adminSessionFromContext(r.Context())
	tx, err := s.store.Pool().Begin(r.Context())
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(r.Context()) //nolint:errcheck
	var id string
	err = tx.QueryRow(r.Context(), `INSERT INTO game_events (kind, title, multiplier, goal, starts_at, ends_at, created_by)
		VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id::text`,
		req.Kind, req.Title, req.Multiplier, req.Goal, req.StartsAt, req.EndsAt, session.AdminID).Scan(&id)
	if err == nil {
		meta, _ := json.Marshal(map[string]any{"kind": req.Kind, "title": req.Title, "multiplier": req.Multiplier, "goal": req.Goal,
			"startsAt": req.StartsAt, "endsAt": req.EndsAt})
		err = auditAdmin(r.Context(), tx, session.AdminID, "ADMIN_SCHEDULE_EVENT", "event", id, p, requestID(r), json.RawMessage(meta))
	}
	if err == nil {
		err = tx.Commit(r.Context())
	}
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"id": id})
}

// POST /admin/v1/events/{id}/cancel (audited). Points already scored stay,
// but a cancelled event pays no rewards.
func (s *Server) handleAdminCancelEvent(w http.ResponseWriter, r *http.Request) {
	body, ok := decodeRawJSON(w, r)
	if !ok {
		return
	}
	p := payloadFromRaw(body)
	if !requireReason(w, p) {
		return
	}
	id := chi.URLParam(r, "id")
	if !isUUID(id) {
		writeError(w, http.StatusNotFound, CodeNotFound, "no such event")
		return
	}
	session := adminSessionFromContext(r.Context())
	tx, err := s.store.Pool().Begin(r.Context())
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(r.Context()) //nolint:errcheck
	tag, err := tx.Exec(r.Context(), `UPDATE game_events SET cancelled_at = now() WHERE id = $1 AND cancelled_at IS NULL AND ends_at > now()`, id)
	if err == nil && tag.RowsAffected() == 0 {
		writeError(w, http.StatusConflict, CodeRequirementNotMet, "event not found, already over or already cancelled")
		return
	}
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, "ADMIN_CANCEL_EVENT", "event", id, p, requestID(r), nil)
	}
	if err == nil {
		err = tx.Commit(r.Context())
	}
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
