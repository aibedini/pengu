package httpapi

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"pengu/internal/social"
	"pengu/internal/store"
)

// Error codes for revenge rematches and district moves.
const (
	CodeRivalryNotAllowed = "RIVALRY_NOT_ALLOWED"
	CodeRivalryTooSoon    = "RIVALRY_TOO_SOON"
	CodeDistrictFull      = "DISTRICT_FULL"
)

// District join cap: no district may take a new family while it holds this
// share of the fighters of the latest turf night (only once the city has
// TurfCapMinFighters, so a young server is not blocked).
const (
	TurfJoinCapShare   = 0.40
	TurfCapMinFighters = 20
	turfLiveCacheTTL   = 5 * time.Second
)

type rivalryRequest struct {
	FightID string `json:"fightId"`
}

// handleCreateRivalry implements POST /api/v1/rivalries: the loser of a
// settled night fight asks the winner for a rematch.
func (s *Server) handleCreateRivalry(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.hideoutActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return
	}
	var req rivalryRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if !isUUID(req.FightID) {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "fightId must be a fight id")
		return
	}
	var opp string
	if err := s.store.Pool().QueryRow(r.Context(),
		`SELECT user_id::text FROM fight_players WHERE fight_id = $1 AND user_id <> $2`, req.FightID, user.ID).Scan(&opp); err == nil {
		if same, err := s.store.SameCluster(r.Context(), user.ID, opp); err == nil && same {
			writeError(w, http.StatusConflict, CodeRivalryNotAllowed, "revenge is not allowed between linked accounts")
			return
		}
	}
	rv, err := s.store.CreateRivalry(r.Context(), user.ID, req.FightID)
	switch {
	case errors.Is(err, store.ErrRivalryNotAllowed):
		writeError(w, http.StatusConflict, CodeRivalryNotAllowed, err.Error())
		return
	case errors.Is(err, store.ErrRivalryTooSoon):
		writeError(w, http.StatusConflict, CodeRivalryTooSoon, err.Error())
		return
	case err != nil:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if rv.Status == "PENDING" {
		_ = social.Notify(r.Context(), s.store.Pool(), rv.TargetID, social.KindRivalryRequest,
			map[string]any{"rivalryId": rv.ID, "from": rv.ChallengerName})
	}
	writeJSON(w, http.StatusOK, rv)
}

func (s *Server) respondRivalry(w http.ResponseWriter, r *http.Request, accept bool) {
	user := UserFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !isUUID(id) {
		writeError(w, http.StatusNotFound, CodeNotFound, "revenge request not found")
		return
	}
	rv, err := s.store.RespondRivalry(r.Context(), id, user.ID, accept)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, CodeNotFound, "no pending revenge request with that id")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if accept {
		_ = social.Notify(r.Context(), s.store.Pool(), rv.ChallengerID, social.KindRivalryAccepted,
			map[string]any{"rivalryId": rv.ID, "from": rv.TargetName})
	}
	writeJSON(w, http.StatusOK, rv)
}

// handleAcceptRivalry implements POST /api/v1/rivalries/{id}/accept.
func (s *Server) handleAcceptRivalry(w http.ResponseWriter, r *http.Request) {
	s.respondRivalry(w, r, true)
}

// handleDeclineRivalry implements POST /api/v1/rivalries/{id}/decline.
func (s *Server) handleDeclineRivalry(w http.ResponseWriter, r *http.Request) {
	s.respondRivalry(w, r, false)
}

// handleRivalries implements GET /api/v1/rivalries.
func (s *Server) handleRivalries(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	list, err := s.store.ListRivalries(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"rivalries": list})
}

type turfLiveDTO struct {
	store.TurfLive
	WeeklyHolder *weeklyHolderDTO `json:"weeklyHolder"`
}

type weeklyHolderDTO struct {
	DistrictID int `json:"districtId"`
	NightsWon  int `json:"nightsWon"`
}

// handleTurfLive implements GET /api/v1/turf/live: the running tally of the
// latest turf night (cached a few seconds; the war page polls it).
func (s *Server) handleTurfLive(w http.ResponseWriter, r *http.Request) {
	v, err := s.turfLiveCache.Get(r.Context(), "live", func(ctx context.Context) (turfLiveDTO, error) {
		live, err := s.store.LatestTurfLive(ctx)
		if err != nil {
			return turfLiveDTO{}, err
		}
		out := turfLiveDTO{TurfLive: live}
		if id, n, ok, err := s.store.WeeklyHolder(ctx); err != nil {
			return turfLiveDTO{}, err
		} else if ok {
			out.WeeklyHolder = &weeklyHolderDTO{DistrictID: id, NightsWon: n}
		}
		return out, nil
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, v)
}

// districtFull reports whether a district already holds the join-cap share
// of the city's fighters.
func (s *Server) districtFull(r *http.Request, districtID int) (bool, error) {
	shares, total, err := s.store.DistrictShares(r.Context())
	if err != nil || total < TurfCapMinFighters {
		return false, err
	}
	return shares[districtID] >= TurfJoinCapShare, nil
}
