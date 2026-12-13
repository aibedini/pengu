package httpapi

import (
	"context"
	"errors"
	"log"
	"net/http"

	"pengu/internal/progress"
)

// Game events that can unlock achievements.
const (
	eventMessageSent   = "message_sent"
	eventBuildStarted  = "build_started"
	eventDistrictMoved = "district_moved"
	eventResearched    = "researched"
	eventDonated       = "donated"
	eventTraded        = "traded"
	eventCrewChanged   = "crew_changed"
	eventScouted       = "scouted"
	eventRaided        = "raided"
	eventExpanded      = "expanded"
)

// onGameEvent re-checks achievements after a player action. Failures are
// logged, never surfaced: the action itself already succeeded.
func (s *Server) onGameEvent(ctx context.Context, userID, event string) {
	s.funnelStep(ctx, userID, event)
	s.addPassPoints(ctx, userID, event)
	if _, err := s.progress.Evaluate(context.WithoutCancel(ctx), userID); err != nil {
		log.Printf("progress: evaluate after %s for %s: %v", event, userID, err)
	}
}

// handleProgress implements GET /api/v1/progress.
func (s *Server) handleProgress(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	p, err := s.progress.Profile(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, p)
}

// handleClaimStreak implements POST /api/v1/streak/claim.
func (s *Server) handleClaimStreak(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.hideoutActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return
	}
	st, fish, xp, err := s.progress.ClaimStreak(r.Context(), user.ID)
	switch {
	case err == nil:
		s.onGameEvent(r.Context(), user.ID, "streak_claimed")
		writeJSON(w, http.StatusOK, map[string]any{"streak": st, "rewardFish": fish, "rewardXp": xp})
	case errors.Is(err, progress.ErrAlreadyClaimed):
		writeError(w, http.StatusConflict, CodeAlreadyClaimed, "today's reward is already claimed")
	default:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
	}
}

// CodeAlreadyClaimed is returned when the daily streak was claimed today.
const CodeAlreadyClaimed = "ALREADY_CLAIMED"
