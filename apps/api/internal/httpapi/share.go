package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"pengu/internal/store"
)

// Shareable result cards («کارت نتیجه»). A player turns a night fight, a
// street fight (bounty hunts are street fights) or their own record into
// a short public link. The server writes the card's snapshot, so nothing
// the client sends is shown. The public page carries the sharer's invite
// code, which feeds the invite ladder. Cards never show coins.

const (
	ShareNight  = "night"
	ShareStreet = "street"
	SharePlayer = "player"
)

type shareRequest struct {
	Kind string `json:"kind"`
	ID   string `json:"id"`
}

// POST /share
func (s *Server) handleCreateShare(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	if s.familyLimited(w, user.ID) {
		return
	}
	var req shareRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	payload := map[string]any{}
	ref := req.ID
	switch req.Kind {
	case ShareNight:
		if !isUUID(req.ID) {
			writeError(w, http.StatusBadRequest, CodeInvalidRequest, "id must be a fight id")
			return
		}
		var result, opponent, night string
		err := s.store.Pool().QueryRow(ctx, `
			SELECT me.result, u.username::text, f.night::text
			  FROM fight_players me JOIN fights f ON f.id = me.fight_id
			  JOIN fight_players them ON them.fight_id = me.fight_id AND them.user_id <> me.user_id
			  JOIN users u ON u.id = them.user_id
			 WHERE me.fight_id = $1 AND me.user_id = $2 AND me.result IS NOT NULL`, req.ID, user.ID).Scan(&result, &opponent, &night)
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, CodeNotFound, "no finished fight of yours with that id")
			return
		}
		if err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
		payload = map[string]any{"result": result, "opponent": opponent, "night": night}
	case ShareStreet:
		if !isUUID(req.ID) {
			writeError(w, http.StatusBadRequest, CodeInvalidRequest, "id must be a fight id")
			return
		}
		var result, opponent string
		var fish int
		var bounty bool
		var at time.Time
		err := s.store.Pool().QueryRow(ctx, `
			SELECT result, ghost_name, fish, COALESCE((inputs->>'bounty')::boolean, false), created_at
			  FROM street_fights WHERE id = $1 AND user_id = $2`, req.ID, user.ID).Scan(&result, &opponent, &fish, &bounty, &at)
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, CodeNotFound, "no street fight of yours with that id")
			return
		}
		if err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
		payload = map[string]any{"result": result, "opponent": opponent, "bounty": bounty, "at": at}
		if bounty {
			var paid int
			_ = s.store.Pool().QueryRow(ctx, `SELECT COALESCE(bh.fish, 0) FROM street_fights sf
				JOIN bounty_hunts bh ON bh.target_id = sf.ghost_user_id AND bh.hunter_id = sf.user_id AND bh.day = sf.day
				WHERE sf.id = $1`, req.ID).Scan(&paid)
			payload["bountyFish"] = paid
		}
	case SharePlayer:
		ref = "me"
		var c playerCard
		if err := s.store.Pool().QueryRow(ctx, `SELECT `+cardCols+` FROM users u `+cardJoins+` WHERE u.id = $1`,
			user.ID, s.seasonNow(), s.gameDay(time.Now())).
			Scan(&c.Username, &c.Level, &c.DistrictID, &c.DistrictName, &c.FamilyTag, &c.FamilyName, &c.SeasonPoints, &c.ActiveToday); err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
		finishCard(&c, 0)
		var wins, fights int
		_ = s.store.Pool().QueryRow(ctx, `SELECT count(*) FILTER (WHERE result = 'WIN'), count(*) FROM fight_players WHERE user_id = $1 AND result IS NOT NULL`, user.ID).Scan(&wins, &fights)
		payload = map[string]any{"level": c.Level, "league": c.League, "division": c.Division, "district": c.DistrictName,
			"familyTag": c.FamilyTag, "nightWins": wins, "nightFights": fights}
	default:
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "kind must be night, street or player")
		return
	}
	raw, _ := json.Marshal(payload)
	var code string
	for range 5 {
		fresh, err := store.NewReferralCode()
		if err != nil {
			break
		}
		// One card per thing shared: sharing again returns the same link,
		// with the snapshot refreshed (the player card changes over time).
		err = s.store.Pool().QueryRow(ctx, `
			INSERT INTO share_cards (code, user_id, kind, ref_id, payload) VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (user_id, kind, ref_id) DO UPDATE SET payload = EXCLUDED.payload
			RETURNING code`, fresh, user.ID, req.Kind, ref, raw).Scan(&code)
		if err == nil {
			break
		}
	}
	if code == "" {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	s.onGameEvent(ctx, user.ID, "shared")
	writeJSON(w, http.StatusOK, map[string]any{"code": code, "path": "/s/" + code})
}

// GET /share/{code} is public: the card, who shared it and their invite code.
func (s *Server) handleGetShare(w http.ResponseWriter, r *http.Request) {
	code := chi.URLParam(r, "code")
	if len(code) != store.ReferralCodeLength {
		writeError(w, http.StatusNotFound, CodeNotFound, "no such card")
		return
	}
	var kind, username, refCode, userID string
	var payload json.RawMessage
	var created time.Time
	err := s.store.Pool().QueryRow(r.Context(), `
		UPDATE share_cards sc SET views = views + 1 FROM users u
		 WHERE sc.code = $1 AND u.id = sc.user_id
		RETURNING sc.kind, sc.payload, u.username::text, u.referral_code, sc.created_at, u.id::text`, code).
		Scan(&kind, &payload, &username, &refCode, &created, &userID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, CodeNotFound, "no such card")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=60")
	writeJSON(w, http.StatusOK, map[string]any{
		"kind": kind, "payload": payload, "username": username, "referralCode": refCode,
		"createdAt": created, "style": s.styleOf(r.Context(), userID),
	})
}

func (s *Server) mountShareRoutes(r chi.Router) {
	r.Get("/share/{code}", s.handleGetShare)
	r.Group(func(r chi.Router) {
		r.Use(s.requireAuth)
		r.Post("/share", s.handleCreateShare)
		r.Get("/invite", s.handleInvite)
		r.Post("/invite/claim", s.handleInviteClaim)
		r.Get("/cosmetics", s.handleCosmetics)
		r.Put("/cosmetics/style", s.handlePutStyle)
	})
}
