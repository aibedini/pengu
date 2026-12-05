package httpapi

import (
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"

	"pengu/internal/progress"
)

// CodeMissionNotReady: the mission's goal is not reached yet.
const CodeMissionNotReady = "MISSION_NOT_READY"

// handleMissions implements GET /api/v1/missions: today's and this week's
// fight missions with progress counted by the server.
func (s *Server) handleMissions(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	b, err := s.progress.MissionBoard(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, b)
}

// handleClaimMission implements POST /api/v1/missions/{key}/claim.
func (s *Server) handleClaimMission(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.hideoutActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return
	}
	st, err := s.progress.ClaimMission(r.Context(), user.ID, chi.URLParam(r, "key"))
	switch {
	case err == nil:
		s.onGameEvent(r.Context(), user.ID, "mission_claimed")
		writeJSON(w, http.StatusOK, st)
	case errors.Is(err, progress.ErrUnknownMission):
		writeError(w, http.StatusNotFound, CodeNotFound, "no such mission")
	case errors.Is(err, progress.ErrMissionClaimed):
		writeError(w, http.StatusConflict, CodeAlreadyClaimed, "mission already claimed this period")
	case errors.Is(err, progress.ErrMissionNotReady):
		writeError(w, http.StatusConflict, CodeMissionNotReady, "mission not finished yet")
	default:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
	}
}
