package httpapi

import (
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"

	"pengu/internal/hideout"
)

// Error codes for crew and raids.
const (
	CodeCrewHousing  = "CREW_HOUSING_FULL"
	CodeRaidCooldown = "RAID_COOLDOWN"
	CodeRaidShielded = "TARGET_SHIELDED"
	CodeRaidTarget   = "INVALID_TARGET"
	CodeNoCrew       = "CREW_REQUIRED"
)

type crewCountRequest struct {
	Count int `json:"count"`
}

type crewAssignRequest struct {
	Jobs map[string]int `json:"jobs"`
}

func (s *Server) writeCrewResult(w http.ResponseWriter, r *http.Request, userID string, v hideout.View, err error) {
	switch {
	case err == nil:
		s.onGameEvent(r.Context(), userID, eventCrewChanged)
		writeJSON(w, http.StatusOK, toHideoutDTO(v))
	case errors.Is(err, hideout.ErrBadCrew):
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, err.Error())
	case errors.Is(err, hideout.ErrCrewHousing):
		writeError(w, http.StatusConflict, CodeCrewHousing, "not enough housing: raise your headquarters")
	case errors.Is(err, hideout.ErrCrewTooSmall), errors.Is(err, hideout.ErrUnitCap):
		writeError(w, http.StatusConflict, CodeRequirementNotMet, err.Error())
	case errors.Is(err, hideout.ErrInsufficientStock):
		writeError(w, http.StatusConflict, CodeInsufficientStock, "not enough fish")
	default:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
	}
}

// handleHireCrew implements POST /api/v1/hideout/crew/hire.
func (s *Server) handleHireCrew(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.hideoutActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return
	}
	var req crewCountRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	v, err := s.hideout.Hire(r.Context(), user.ID, req.Count)
	s.writeCrewResult(w, r, user.ID, v, err)
}

// handleDismissCrew implements POST /api/v1/hideout/crew/dismiss.
func (s *Server) handleDismissCrew(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.hideoutActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return
	}
	var req crewCountRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	v, err := s.hideout.Dismiss(r.Context(), user.ID, req.Count)
	s.writeCrewResult(w, r, user.ID, v, err)
}

// handleAssignCrew implements PUT /api/v1/hideout/crew.
func (s *Server) handleAssignCrew(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.hideoutActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return
	}
	var req crewAssignRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	v, err := s.hideout.Assign(r.Context(), user.ID, req.Jobs)
	s.writeCrewResult(w, r, user.ID, v, err)
}

// handleRaidBoard implements GET /api/v1/raids.
func (s *Server) handleRaidBoard(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	st, err := s.hideout.RaidBoard(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, st)
}

// writeRaidError maps raid and scouting errors to responses.
func writeRaidError(w http.ResponseWriter, err error) {
	var cd hideout.RaidCooldownError
	switch {
	case errors.As(err, &cd):
		writeJSON(w, http.StatusConflict, map[string]any{
			"code": CodeRaidCooldown, "message": err.Error(), "until": cd.Until.UTC().Format(time.RFC3339)})
	case errors.Is(err, hideout.ErrRaidTarget):
		writeError(w, http.StatusNotFound, CodeRaidTarget, "no such rival hideout")
	case errors.Is(err, hideout.ErrRaidTeammate), errors.Is(err, hideout.ErrRaidHQ):
		writeError(w, http.StatusConflict, CodeRaidTarget, err.Error())
	case errors.Is(err, hideout.ErrRaidShielded):
		writeError(w, http.StatusConflict, CodeRaidShielded, "that hideout is under protection")
	case errors.Is(err, hideout.ErrRaidAllied):
		writeError(w, http.StatusConflict, CodeAllied, "your families have a pact")
	case errors.Is(err, hideout.ErrNoMuscle), errors.Is(err, hideout.ErrNoLookouts):
		writeError(w, http.StatusConflict, CodeNoCrew, err.Error())
	case errors.Is(err, hideout.ErrInsufficientStock):
		writeError(w, http.StatusConflict, CodeInsufficientStock, "not enough fish")
	default:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
	}
}

// handleScout implements POST /api/v1/raids/{hideoutId}/scout.
func (s *Server) handleScout(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.hideoutActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return
	}
	id := chi.URLParam(r, "hideoutId")
	if !isUUID(id) {
		writeError(w, http.StatusNotFound, CodeRaidTarget, "no such rival hideout")
		return
	}
	var body struct {
		Mission string `json:"mission"`
	}
	if r.ContentLength > 0 && !decodeJSON(w, r, &body) {
		return
	}
	if s.onVacation(r.Context(), user.ID) {
		writeError(w, http.StatusConflict, CodeOnVacation, "you are on vacation")
		return
	}
	sc, err := s.hideout.Scout(r.Context(), user.ID, id, body.Mission)
	switch {
	case errors.Is(err, hideout.ErrUnknownMission):
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "unknown mission")
		return
	case errors.Is(err, hideout.ErrNeedsRadioRoom):
		writeError(w, http.StatusConflict, CodeRequirementNotMet, "this mission needs a radio room")
		return
	case err != nil:
		writeRaidError(w, err)
		return
	}
	s.onGameEvent(r.Context(), user.ID, eventScouted)
	writeJSON(w, http.StatusOK, sc)
}

// handleRaid implements POST /api/v1/raids/{hideoutId}/attack.
func (s *Server) handleRaid(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.hideoutActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return
	}
	id := chi.URLParam(r, "hideoutId")
	if !isUUID(id) {
		writeError(w, http.StatusNotFound, CodeRaidTarget, "no such rival hideout")
		return
	}
	if s.jailedUntil(r.Context(), user.ID) != nil {
		writeError(w, http.StatusConflict, CodeJailed, "you are in jail")
		return
	}
	if s.onVacation(r.Context(), user.ID) {
		writeError(w, http.StatusConflict, CodeOnVacation, "you are on vacation")
		return
	}
	res, err := s.hideout.Raid(r.Context(), user.ID, id)
	if err != nil {
		writeRaidError(w, err)
		return
	}
	s.addRaidHeat(r.Context(), user.ID, res.LawyerCutPct)
	s.onGameEvent(r.Context(), user.ID, eventRaided)
	writeJSON(w, http.StatusOK, res)
}
