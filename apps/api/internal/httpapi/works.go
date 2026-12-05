package httpapi

import (
	"errors"
	"net/http"

	"pengu/internal/hideout"
)

// CodeWorksMaxed is returned when the district works cannot grow further.
const CodeWorksMaxed = "WORKS_MAXED"

// handleDistrictWorks implements GET /api/v1/district/works.
func (s *Server) handleDistrictWorks(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	works, err := s.hideout.DistrictWorks(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, works)
}

type donateRequest struct {
	Fish int64 `json:"fish"`
}

// handleDonate implements POST /api/v1/district/works/donate.
func (s *Server) handleDonate(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.hideoutActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return
	}
	var req donateRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	works, leveled, err := s.hideout.Donate(r.Context(), user.ID, req.Fish)
	switch {
	case err == nil:
		s.onGameEvent(r.Context(), user.ID, eventDonated)
		writeJSON(w, http.StatusOK, map[string]any{"works": works, "leveledUp": leveled})
	case errors.Is(err, hideout.ErrBadDonation):
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "fish must be between 10 and 1000000")
	case errors.Is(err, hideout.ErrInsufficientStock):
		writeError(w, http.StatusConflict, CodeInsufficientStock, "not enough fish")
	case errors.Is(err, hideout.ErrWorksMaxed):
		writeError(w, http.StatusConflict, CodeWorksMaxed, "the district works are at max level")
	default:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
	}
}
