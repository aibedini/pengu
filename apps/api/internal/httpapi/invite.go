package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"pengu/internal/hideout"
)

// The invite ladder («نردبان دعوت»). A friend who signs up with your code
// and reaches level 5 is an "active friend". Rewards are fish and
// cosmetics, never coins and never fight power (the older 50-voucher
// referral reward on activation stays as it was). Linked accounts do not
// count.

const (
	inviteActiveLevel = 5
	inviteStarLevel   = 10
	inviteFishLevel5  = 50
	inviteFishLevel10 = 100
)

type inviteTier struct {
	Need     int    `json:"need"`
	Fish     int    `json:"fish"`
	Cosmetic string `json:"cosmetic"`
	Reached  bool   `json:"reached"`
	Claimed  bool   `json:"claimed"`
}

var inviteTiers = []inviteTier{
	{Need: 1, Fish: 150, Cosmetic: "frame_ice"},
	{Need: 3, Fish: 400, Cosmetic: "color_ice"},
	{Need: 5, Fish: 800, Cosmetic: "frame_gold"},
	{Need: 10, Fish: 2000, Cosmetic: "frame_godfather"},
}

type invitedFriend struct {
	Username string    `json:"username"`
	Level    int       `json:"level"`
	Joined   time.Time `json:"joined"`
	Active   bool      `json:"active"`
	Linked   bool      `json:"linked"` // same person or same device: does not count
	id       string
}

type inviteReward struct {
	Key      string
	Fish     int
	Cosmetic string
}

// inviteState lists invited friends and every reward due, paid or not.
func (s *Server) inviteState(ctx context.Context, userID string) ([]invitedFriend, []inviteTier, []inviteReward, map[string]bool, error) {
	rows, err := s.store.Pool().Query(ctx, `
		SELECT u.id::text, u.username::text, COALESCE(ps.level, 1), r.created_at,
		       EXISTS (SELECT 1 FROM account_clusters x JOIN account_clusters y ON y.cluster_id = x.cluster_id
		                WHERE x.user_id = $1 AND y.user_id = u.id)
		  FROM referrals r JOIN users u ON u.id = r.referred_user_id
		  LEFT JOIN player_stats ps ON ps.user_id = u.id
		 WHERE r.referrer_user_id = $1
		 ORDER BY COALESCE(ps.level, 1) DESC, r.created_at`, userID)
	if err != nil {
		return nil, nil, nil, nil, err
	}
	friends := []invitedFriend{}
	for rows.Next() {
		var f invitedFriend
		if err := rows.Scan(&f.id, &f.Username, &f.Level, &f.Joined, &f.Linked); err != nil {
			rows.Close()
			return nil, nil, nil, nil, err
		}
		f.Active = !f.Linked && f.Level >= inviteActiveLevel
		friends = append(friends, f)
	}
	rows.Close()
	paid := map[string]bool{}
	prow, err := s.store.Pool().Query(ctx, `SELECT key FROM referral_rewards WHERE user_id = $1`, userID)
	if err != nil {
		return nil, nil, nil, nil, err
	}
	for prow.Next() {
		var k string
		if prow.Scan(&k) == nil {
			paid[k] = true
		}
	}
	prow.Close()

	active := 0
	var due []inviteReward
	for _, f := range friends {
		if !f.Active {
			continue
		}
		active++
		due = append(due, inviteReward{Key: "lvl5:" + f.id, Fish: inviteFishLevel5})
		if f.Level >= inviteStarLevel {
			due = append(due, inviteReward{Key: "lvl10:" + f.id, Fish: inviteFishLevel10})
		}
	}
	tiers := make([]inviteTier, len(inviteTiers))
	for i, t := range inviteTiers {
		t.Reached = active >= t.Need
		key := fmt.Sprintf("tier:%d", t.Need)
		t.Claimed = paid[key]
		if t.Reached {
			due = append(due, inviteReward{Key: key, Fish: t.Fish, Cosmetic: t.Cosmetic})
		}
		tiers[i] = t
	}
	return friends, tiers, due, paid, nil
}

// GET /invite
func (s *Server) handleInvite(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	friends, tiers, due, paid, err := s.inviteState(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	ref, err := s.store.GetReferralInfo(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	claimable, active := 0, 0
	for _, d := range due {
		if !paid[d.Key] {
			claimable += d.Fish
		}
	}
	for _, f := range friends {
		if f.Active {
			active++
		}
	}
	hasNew := false
	for _, d := range due {
		if !paid[d.Key] {
			hasNew = true
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{
		"code": ref.Code, "friends": friends, "active": active, "tiers": tiers,
		"claimableFish": claimable, "canClaim": hasNew,
		"rules": map[string]int{"activeLevel": inviteActiveLevel, "starLevel": inviteStarLevel, "fishLevel5": inviteFishLevel5, "fishLevel10": inviteFishLevel10},
	})
}

// POST /invite/claim pays every invite reward due and not yet paid.
func (s *Server) handleInviteClaim(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	if s.familyLimited(w, user.ID) {
		return
	}
	_, _, due, _, err := s.inviteState(ctx, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	fish := 0
	cosmetics := []string{}
	for _, d := range due {
		// The primary key makes each reward pay once, even with two requests.
		tag, err := tx.Exec(ctx, `INSERT INTO referral_rewards (user_id, key, fish, cosmetic) VALUES ($1, $2, $3, NULLIF($4, ''))
			ON CONFLICT DO NOTHING`, user.ID, d.Key, d.Fish, d.Cosmetic)
		if err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
		if tag.RowsAffected() == 0 {
			continue
		}
		fish += d.Fish
		if d.Cosmetic != "" {
			if err := grantCosmetic(ctx, tx, user.ID, d.Cosmetic, "invite"); err != nil {
				writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
				return
			}
			cosmetics = append(cosmetics, d.Cosmetic)
		}
	}
	if fish == 0 && len(cosmetics) == 0 {
		writeError(w, http.StatusConflict, CodeAlreadyClaimed, "nothing to claim")
		return
	}
	if fish > 0 {
		if err := s.hideout.AddGoods(ctx, tx, user.ID, map[string]int64{hideout.Fish: int64(fish)}); err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
	}
	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"fish": fish, "cosmetics": cosmetics})
}

// inviteTodo shows unclaimed invite rewards on the "what now?" list.
func (s *Server) inviteTodo(ctx context.Context, userID string) []todoItem {
	_, _, due, paid, err := s.inviteState(ctx, userID)
	if err != nil {
		return nil
	}
	for _, d := range due {
		if !paid[d.Key] {
			return []todoItem{{Key: todoInvite, Href: "/invite", rank: 27}}
		}
	}
	return nil
}
