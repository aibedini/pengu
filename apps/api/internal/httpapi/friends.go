package httpapi

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"pengu/internal/league"
	"pengu/internal/social"
)

// Friends («رفیق») and blood rivals («دشمن خونی»). A player follows others;
// following is one-way and mutual when both follow. Blood rivals are not
// chosen: they are the fighters you met most in night fights lately.

// CodeTooMany: a list is full.
const CodeTooMany = "TOO_MANY"

const (
	maxFriends    = 200
	rivalLookback = 60 // days
	rivalMinMeets = 2
)

// playerCard is what anyone may see about a player.
type playerCard struct {
	Username     string  `json:"username"`
	Level        int     `json:"level"`
	DistrictID   int     `json:"districtId"`
	DistrictName string  `json:"districtName"`
	FamilyTag    *string `json:"familyTag"`
	FamilyName   *string `json:"familyName"`
	SeasonPoints int     `json:"seasonPoints"`
	League       string  `json:"league"`
	Division     int     `json:"division"`
	ActiveToday  bool    `json:"activeToday"`
}

// headToHead is the night-fight record between the viewer and someone.
type headToHead struct {
	Wins   int `json:"wins"`
	Losses int `json:"losses"`
	Draws  int `json:"draws"`
}

type friendRow struct {
	playerCard
	Mutual bool       `json:"mutual"`
	Since  time.Time  `json:"since"`
	H2H    headToHead `json:"h2h"`
}

type rivalRow struct {
	playerCard
	H2H       headToHead `json:"h2h"`
	LastNight string     `json:"lastNight"`
	Following bool       `json:"following"`
}

const cardCols = `u.username::text, COALESCE(ps.level, 1), COALESCE(h.district_id, 0), COALESCE(d.name, ''),
	f.tag::text, f.name::text,
	COALESCE((SELECT points FROM season_standings ss WHERE ss.user_id = u.id AND ss.season = $2), 0),
	EXISTS (SELECT 1 FROM player_days pd WHERE pd.user_id = u.id AND pd.day = $3::date)`

const cardJoins = `LEFT JOIN player_stats ps ON ps.user_id = u.id
	LEFT JOIN hideouts h ON h.user_id = u.id AND h.is_home
	LEFT JOIN districts d ON d.id = h.district_id
	LEFT JOIN family_members fm ON fm.user_id = u.id
	LEFT JOIN families f ON f.id = fm.family_id`

func (s *Server) seasonNow() int { return league.SeasonOf(s.gameDay(time.Now())) }

func finishCard(c *playerCard, rank int) {
	p := league.Place(c.SeasonPoints, rank)
	c.League, c.Division = p.League, p.Division
}

// h2hSQL counts night-fight results of $1 against the row's user id (col).
func h2hSQL(col string) string {
	return `
	SELECT count(*) FILTER (WHERE me.result = 'WIN'), count(*) FILTER (WHERE me.result = 'LOSS'),
	       count(*) FILTER (WHERE me.result = 'DRAW')
	  FROM fight_players me JOIN fight_players them ON them.fight_id = me.fight_id AND them.user_id = ` + col + `
	 WHERE me.user_id = $1 AND me.result IS NOT NULL`
}

func (s *Server) friendList(ctx context.Context, userID string) ([]friendRow, error) {
	rows, err := s.store.Pool().Query(ctx, `
		SELECT `+cardCols+`, EXISTS (SELECT 1 FROM friends b WHERE b.user_id = fr.friend_id AND b.friend_id = $1), fr.created_at, u.id
		  FROM friends fr JOIN users u ON u.id = fr.friend_id `+cardJoins+`
		 WHERE fr.user_id = $1
		 ORDER BY 7 DESC, u.username`, userID, s.seasonNow(), s.gameDay(time.Now()))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []friendRow{}
	ids := []string{}
	for rows.Next() {
		var f friendRow
		var id string
		if err := rows.Scan(&f.Username, &f.Level, &f.DistrictID, &f.DistrictName, &f.FamilyTag, &f.FamilyName,
			&f.SeasonPoints, &f.ActiveToday, &f.Mutual, &f.Since, &id); err != nil {
			return nil, err
		}
		finishCard(&f.playerCard, 0)
		out = append(out, f)
		ids = append(ids, id)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	for i, id := range ids {
		_ = s.store.Pool().QueryRow(ctx, h2hSQL("$2"), userID, id).Scan(&out[i].H2H.Wins, &out[i].H2H.Losses, &out[i].H2H.Draws)
	}
	return out, nil
}

// rivals are the fighters met at least twice in night fights in the last
// 60 days, most met first.
func (s *Server) rivals(ctx context.Context, userID string, limit int) ([]rivalRow, error) {
	rows, err := s.store.Pool().Query(ctx, `
		WITH met AS (
			SELECT them.user_id AS uid, count(*) AS n, max(f.night) AS last,
			       count(*) FILTER (WHERE me.result = 'WIN') AS w, count(*) FILTER (WHERE me.result = 'LOSS') AS l,
			       count(*) FILTER (WHERE me.result = 'DRAW') AS dr
			  FROM fight_players me
			  JOIN fight_players them ON them.fight_id = me.fight_id AND them.user_id <> me.user_id
			  JOIN fights f ON f.id = me.fight_id
			 WHERE me.user_id = $1 AND me.result IS NOT NULL AND f.night >= $3::date - $4::int
			 GROUP BY them.user_id HAVING count(*) >= $5
		)
		SELECT `+cardCols+`, met.w, met.l, met.dr, met.last::text,
		       EXISTS (SELECT 1 FROM friends fr WHERE fr.user_id = $1 AND fr.friend_id = u.id)
		  FROM met JOIN users u ON u.id = met.uid `+cardJoins+`
		 ORDER BY met.n DESC, met.last DESC LIMIT $6`,
		userID, s.seasonNow(), s.gameDay(time.Now()), rivalLookback, rivalMinMeets, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []rivalRow{}
	for rows.Next() {
		var r rivalRow
		if err := rows.Scan(&r.Username, &r.Level, &r.DistrictID, &r.DistrictName, &r.FamilyTag, &r.FamilyName,
			&r.SeasonPoints, &r.ActiveToday, &r.H2H.Wins, &r.H2H.Losses, &r.H2H.Draws, &r.LastNight, &r.Following); err != nil {
			return nil, err
		}
		finishCard(&r.playerCard, 0)
		out = append(out, r)
	}
	return out, rows.Err()
}

// GET /friends
func (s *Server) handleFriends(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	friends, err := s.friendList(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	rivals, err := s.rivals(r.Context(), user.ID, 10)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	var followers int
	_ = s.store.Pool().QueryRow(r.Context(), `SELECT count(*) FROM friends WHERE friend_id = $1`, user.ID).Scan(&followers)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{"friends": friends, "rivals": rivals, "followers": followers, "max": maxFriends})
}

// PUT /friends/{username}
func (s *Server) handleFollow(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if s.familyLimited(w, user.ID) {
		return
	}
	target, err := s.store.GetUserByUsername(r.Context(), chi.URLParam(r, "username"))
	if err != nil {
		writeError(w, http.StatusNotFound, CodeNotFound, "no such player")
		return
	}
	if target.ID == user.ID {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "you cannot follow yourself")
		return
	}
	tx, err := s.store.BeginTx(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(r.Context()) //nolint:errcheck
	var n int
	_ = tx.QueryRow(r.Context(), `SELECT count(*) FROM friends WHERE user_id = $1`, user.ID).Scan(&n)
	if n >= maxFriends {
		writeError(w, http.StatusConflict, CodeTooMany, "friend list is full")
		return
	}
	tag, err := tx.Exec(r.Context(), `INSERT INTO friends (user_id, friend_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, user.ID, target.ID)
	if err == nil && tag.RowsAffected() == 1 {
		err = social.Notify(r.Context(), tx, target.ID, "friend_followed", map[string]any{"from": user.Username})
	}
	if err == nil {
		err = tx.Commit(r.Context())
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	s.onGameEvent(r.Context(), user.ID, "friend_added")
	w.WriteHeader(http.StatusNoContent)
}

// DELETE /friends/{username}
func (s *Server) handleUnfollow(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	target, err := s.store.GetUserByUsername(r.Context(), chi.URLParam(r, "username"))
	if err != nil {
		writeError(w, http.StatusNotFound, CodeNotFound, "no such player")
		return
	}
	if _, err := s.store.Pool().Exec(r.Context(), `DELETE FROM friends WHERE user_id = $1 AND friend_id = $2`, user.ID, target.ID); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// GET /players/{username}: a player's public card plus the viewer's record
// against them and whether the viewer follows them.
func (s *Server) handlePlayer(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	var c playerCard
	var id string
	err := s.store.Pool().QueryRow(ctx, `SELECT `+cardCols+`, u.id FROM users u `+cardJoins+` WHERE u.username = $1`,
		chi.URLParam(r, "username"), s.seasonNow(), s.gameDay(time.Now())).
		Scan(&c.Username, &c.Level, &c.DistrictID, &c.DistrictName, &c.FamilyTag, &c.FamilyName, &c.SeasonPoints, &c.ActiveToday, &id)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, CodeNotFound, "no such player")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	finishCard(&c, 0)
	var h headToHead
	_ = s.store.Pool().QueryRow(ctx, h2hSQL("$2"), user.ID, id).Scan(&h.Wins, &h.Losses, &h.Draws)
	var following, followsMe bool
	_ = s.store.Pool().QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM friends WHERE user_id = $1 AND friend_id = $2),
		EXISTS (SELECT 1 FROM friends WHERE user_id = $2 AND friend_id = $1)`, user.ID, id).Scan(&following, &followsMe)
	var nightWins, nightFights int
	_ = s.store.Pool().QueryRow(ctx, `SELECT count(*) FILTER (WHERE result = 'WIN'), count(*) FROM fight_players WHERE user_id = $1 AND result IS NOT NULL`, id).Scan(&nightWins, &nightFights)
	var bounty int
	var canBounty bool
	_ = s.store.Pool().QueryRow(ctx, `SELECT COALESCE(sum(fish), 0)::int FROM bounties WHERE target_id = $1 AND status = 'OPEN'`, id).Scan(&bounty)
	if id != user.ID {
		_ = s.store.Pool().QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM (`+bountyTargetsSQL+`) e WHERE e.uid = $2)`, user.ID, id).Scan(&canBounty)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"player": c, "h2h": h, "following": following, "followsMe": followsMe, "me": id == user.ID,
		"nightWins": nightWins, "nightFights": nightFights, "bounty": bounty, "canBounty": canBounty, "style": s.styleOf(ctx, id), "title": s.titleOf(ctx, c.Username),
	})
}
