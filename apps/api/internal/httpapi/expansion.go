package httpapi

import (
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"

	"pengu/internal/hideout"
	"pengu/internal/progress"
)

// Error codes for expansion, favours and the mentor.
const (
	CodeMaxHideouts   = "MAX_HIDEOUTS"
	CodeDistrictTaken = "DISTRICT_TAKEN"
	CodeNotGodfather  = "NOT_GODFATHER"
	CodeNotReady      = "NOT_READY"
)

func (s *Server) allowAction(w http.ResponseWriter, userID string) bool {
	if !s.hideoutActionLimiter.Allow(userID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return false
	}
	return true
}

// handleListHideouts implements GET /api/v1/hideouts.
func (s *Server) handleListHideouts(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	e, err := s.hideout.Hideouts(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, e)
}

type foundRequest struct {
	DistrictID int    `json:"districtId"`
	Name       string `json:"name"`
}

// handleFoundHideout implements POST /api/v1/hideouts.
func (s *Server) handleFoundHideout(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.allowAction(w, user.ID) {
		return
	}
	var req foundRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	v, err := s.hideout.Found(r.Context(), user.ID, req.DistrictID, req.Name)
	switch {
	case err == nil:
		s.onGameEvent(r.Context(), user.ID, eventExpanded)
		writeJSON(w, http.StatusCreated, toHideoutDTO(v))
	case errors.Is(err, hideout.ErrBadName), errors.Is(err, hideout.ErrUnknownDistrict):
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, err.Error())
	case errors.Is(err, hideout.ErrMaxHideouts):
		writeError(w, http.StatusConflict, CodeMaxHideouts, err.Error())
	case errors.Is(err, hideout.ErrDistrictTaken):
		writeError(w, http.StatusConflict, CodeDistrictTaken, err.Error())
	case errors.Is(err, hideout.ErrExpansionLocked):
		writeError(w, http.StatusConflict, CodeRequirementNotMet, err.Error())
	case errors.Is(err, hideout.ErrInsufficientStock):
		writeError(w, http.StatusConflict, CodeInsufficientStock, "not enough resources")
	default:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
	}
}

// handleSelectHideout implements POST /api/v1/hideouts/{id}/select.
func (s *Server) handleSelectHideout(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !isUUID(id) {
		writeError(w, http.StatusNotFound, CodeNotFound, "no such hideout")
		return
	}
	v, err := s.hideout.Select(r.Context(), user.ID, id)
	switch {
	case err == nil:
		writeJSON(w, http.StatusOK, toHideoutDTO(v))
	case errors.Is(err, hideout.ErrNotYourHideout):
		writeError(w, http.StatusNotFound, CodeNotFound, "no such hideout")
	default:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
	}
}

type transferRequest struct {
	To    string           `json:"to"`
	Goods map[string]int64 `json:"goods"`
}

// handleTransfer implements POST /api/v1/hideouts/transfer.
func (s *Server) handleTransfer(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.allowAction(w, user.ID) {
		return
	}
	var req transferRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if !isUUID(req.To) {
		writeError(w, http.StatusNotFound, CodeNotFound, "no such hideout")
		return
	}
	v, err := s.hideout.Transfer(r.Context(), user.ID, req.To, req.Goods)
	switch {
	case err == nil:
		writeJSON(w, http.StatusOK, toHideoutDTO(v))
	case errors.Is(err, hideout.ErrBadTransfer):
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, err.Error())
	case errors.Is(err, hideout.ErrNotYourHideout):
		writeError(w, http.StatusNotFound, CodeNotFound, "no such hideout")
	case errors.Is(err, hideout.ErrInsufficientStock):
		writeError(w, http.StatusConflict, CodeInsufficientStock, "not enough goods")
	default:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
	}
}

// handleGodfather implements GET /api/v1/godfather.
func (s *Server) handleGodfather(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	g, err := s.hideout.GodfatherStatus(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, g)
}

type favorRequest struct {
	Favor string `json:"favor"`
}

// handleClaimFavor implements POST /api/v1/godfather/claim.
func (s *Server) handleClaimFavor(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.allowAction(w, user.ID) {
		return
	}
	var req favorRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	g, err := s.hideout.ClaimFavor(r.Context(), user.ID, req.Favor)
	switch {
	case err == nil:
		writeJSON(w, http.StatusOK, g)
	case errors.Is(err, hideout.ErrUnknownFavor):
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, err.Error())
	case errors.Is(err, hideout.ErrNotGodfather):
		writeError(w, http.StatusForbidden, CodeNotGodfather, err.Error())
	case errors.Is(err, hideout.ErrFavorClaimed):
		writeError(w, http.StatusConflict, CodeAlreadyClaimed, err.Error())
	case errors.Is(err, hideout.ErrCrewHousing):
		writeError(w, http.StatusConflict, CodeCrewHousing, "no room for more crew in this hideout")
	default:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
	}
}

// handleMentor implements GET /api/v1/mentor.
func (s *Server) handleMentor(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	st, err := s.progress.Mentor(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, st)
}

// handleClaimMentor implements POST /api/v1/mentor/claim.
func (s *Server) handleClaimMentor(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.allowAction(w, user.ID) {
		return
	}
	st, step, err := s.progress.ClaimMentor(r.Context(), user.ID)
	switch {
	case err == nil:
		s.onGameEvent(r.Context(), user.ID, "mentor_claimed")
		writeJSON(w, http.StatusOK, map[string]any{"mentor": st, "rewardFish": step.RewardFish, "rewardXp": step.RewardXP})
	case errors.Is(err, progress.ErrMentorDone), errors.Is(err, progress.ErrMentorNotDone):
		writeError(w, http.StatusConflict, CodeNotReady, err.Error())
	default:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
	}
}
