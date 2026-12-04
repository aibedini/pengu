package httpapi

import (
	"context"
	"net/http"
	"strconv"

	"pengu/internal/store"
)

type leaderboardEntry struct {
	Rank          int     `json:"rank"`
	Username      string  `json:"username"`
	Rating        int     `json:"rating"`
	Level         int     `json:"level"`
	Wins          int     `json:"wins"`
	Losses        int     `json:"losses"`
	Draws         int     `json:"draws"`
	WinRate       int     `json:"winRate"`
	Streak        int     `json:"streak"`
	CombatRating  int     `json:"combatRating"`
	LastFightID   *string `json:"lastFightId"`
	IsCurrentUser bool    `json:"isCurrentUser,omitempty"`
}

type leaderboardResponse struct {
	Entries    []leaderboardEntry `json:"entries"`
	NextCursor *string            `json:"nextCursor"`
}

func (s *Server) handleLeaderboard(w http.ResponseWriter, r *http.Request) {
	period := r.URL.Query().Get("period")
	switch period {
	case "weekly", "streak":
	default:
		period = "global" // the store treats unknown periods as global; normalise so cache keys stay bounded
	}
	limitStr := r.URL.Query().Get("limit")
	limit := 50
	if n, err := strconv.Atoi(limitStr); err == nil && n > 0 && n <= 100 {
		limit = n
	}

	user := UserFromContext(r.Context())
	var userID string
	if user != nil {
		userID = user.ID
	}

	// The public board is identical for every caller, so serve it from a
	// short-lived shared cache instead of re-aggregating all fights per hit.
	key := period + ":" + strconv.Itoa(limit)
	rows, err := s.leaderboardCache.Get(r.Context(), key, func(ctx context.Context) ([]store.LeaderboardRow, error) {
		return s.store.Leaderboard(ctx, period, limit, "")
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	entries := make([]leaderboardEntry, 0, len(rows))
	for _, row := range rows {
		var wr int
		total := row.Wins + row.Losses + row.Draws
		if total > 0 {
			wr = (row.Wins * 100) / total
		}
		entries = append(entries, leaderboardEntry{
			Rank:          row.Rank,
			Username:      row.Username,
			Rating:        row.Rating,
			Level:         row.Level,
			Wins:          row.Wins,
			Losses:        row.Losses,
			Draws:         row.Draws,
			WinRate:       wr,
			Streak:        row.Streak,
			CombatRating:  row.CombatRating,
			LastFightID:   row.LastFightID,
			IsCurrentUser: row.UserID == userID,
		})
	}

	var nextCursor *string
	if len(entries) >= limit {
		c := strconv.Itoa(entries[len(entries)-1].Rank + 1)
		nextCursor = &c
	}

	writeJSON(w, http.StatusOK, leaderboardResponse{
		Entries:    entries,
		NextCursor: nextCursor,
	})
}

func (s *Server) handleLeaderboardMe(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	period := r.URL.Query().Get("period")
	if period == "" {
		period = "global"
	}

	row, err := s.store.LeaderboardMe(r.Context(), period, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	var wr int
	total := row.Wins + row.Losses + row.Draws
	if total > 0 {
		wr = (row.Wins * 100) / total
	}

	writeJSON(w, http.StatusOK, leaderboardEntry{
		Rank:          row.Rank,
		Username:      row.Username,
		Rating:        row.Rating,
		Level:         row.Level,
		Wins:          row.Wins,
		Losses:        row.Losses,
		Draws:         row.Draws,
		WinRate:       wr,
		Streak:        row.Streak,
		CombatRating:  row.CombatRating,
		LastFightID:   row.LastFightID,
		IsCurrentUser: true,
	})
}
