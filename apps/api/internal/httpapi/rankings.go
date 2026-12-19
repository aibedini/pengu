package httpapi

import (
	"context"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
)

// More boards («جدول‌های بیشتر»): besides the fight boards in
// leaderboard.go, players can top the city in other ways, so a builder or
// a robber has a board too. Every board is computed by the server and
// cached for a short time; the caller's own place comes with it.

type rankEntry struct {
	Rank   int    `json:"rank"`
	ID     string `json:"-"`
	Name   string `json:"name"`
	Tag    string `json:"tag,omitempty"`
	Value  int64  `json:"value"`
	IsMine bool   `json:"isMine,omitempty"`
}

type rankBoard struct {
	// sql returns (id, name, tag, value) ordered best first, for active players only.
	sql string
	// weekly boards take the week's start as $1.
	weekly bool
	// family boards rank families; "mine" is the caller's family.
	family bool
}

const activeJoin = ` JOIN users u ON u.id = x.id JOIN admissions a ON a.user_id = u.id AND a.status = 'ACTIVE' `

var rankBoards = map[string]rankBoard{
	// Raids won since Monday.
	"raiders": {weekly: true, sql: `SELECT x.id, u.username::text, '', x.v FROM (
		SELECT attacker_id AS id, count(*) AS v FROM raids WHERE won AND created_at >= $1 GROUP BY 1) x` + activeJoin},
	// Sum of every building level in every hideout.
	"builders": {sql: `SELECT x.id, u.username::text, '', x.v FROM (
		SELECT h.user_id AS id, sum(b.level) AS v FROM hideouts h JOIN hideout_buildings b ON b.hideout_id = h.id GROUP BY 1) x` + activeJoin},
	// Street gangs beaten.
	"gangs": {sql: `SELECT x.id, u.username::text, '', x.v FROM (
		SELECT user_id AS id, level - 1 AS v FROM player_gangs WHERE level > 1) x` + activeJoin},
	// Damage to this week's district bosses.
	"boss": {weekly: true, sql: `SELECT x.id, u.username::text, '', x.v FROM (
		SELECT bh.user_id AS id, sum(bh.damage) AS v FROM boss_hits bh JOIN district_bosses b ON b.id = bh.boss_id
		 WHERE b.week = $1::date GROUP BY 1) x` + activeJoin},
	// Fish given to district works, all time.
	"donors": {sql: `SELECT x.id, u.username::text, '', x.v FROM (
		SELECT user_id AS id, sum(fish_total) AS v FROM district_donations GROUP BY 1) x` + activeJoin},
	// Night-fight wins of the family's members since Monday.
	"families": {weekly: true, family: true, sql: `SELECT f.id::text, f.name::text, f.tag::text, x.v FROM (
		SELECT fm.family_id AS id, count(*) AS v FROM fight_players fp
		  JOIN fights fi ON fi.id = fp.fight_id
		  JOIN family_members fm ON fm.user_id = fp.user_id
		 WHERE fp.result = 'WIN' AND fi.settled_at >= $1 GROUP BY 1) x JOIN families f ON f.id = x.id`},
}

const rankLimit = 50

func (s *Server) rankRows(ctx context.Context, key string) ([]rankEntry, error) {
	b := rankBoards[key]
	return s.rankCache.Get(ctx, key, func(ctx context.Context) ([]rankEntry, error) {
		var args []any
		if b.weekly {
			ws := s.weekStart(time.Now())
			if key == "boss" {
				args = append(args, ws.Format("2006-01-02"))
			} else {
				args = append(args, ws)
			}
		}
		// Ties share a place, so the order between them does not matter.
		rows, err := s.store.Pool().Query(ctx, `SELECT id, name, tag, v, rank() OVER (ORDER BY v DESC)::int FROM (`+b.sql+`) t(id, name, tag, v)
			WHERE v > 0 ORDER BY v DESC, name LIMIT 1000`, args...)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		var out []rankEntry
		for rows.Next() {
			var e rankEntry
			if err := rows.Scan(&e.ID, &e.Name, &e.Tag, &e.Value, &e.Rank); err != nil {
				return nil, err
			}
			out = append(out, e)
		}
		return out, rows.Err()
	})
}

// GET /rankings?board=raiders|builders|gangs|boss|donors|families
func (s *Server) handleRankings(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	key := r.URL.Query().Get("board")
	b, ok := rankBoards[key]
	if !ok {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "unknown board")
		return
	}
	all, err := s.rankRows(r.Context(), key)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	mineID := user.ID
	if b.family {
		mineID = ""
		_ = s.store.Pool().QueryRow(r.Context(), `SELECT family_id::text FROM family_members WHERE user_id = $1`, user.ID).Scan(&mineID)
	}
	var me *rankEntry
	entries := make([]rankEntry, 0, rankLimit)
	for i, e := range all {
		e.IsMine = mineID != "" && e.ID == mineID
		if e.IsMine {
			c := e
			me = &c
		}
		if i < rankLimit {
			entries = append(entries, e)
		}
	}
	var resets *time.Time
	if b.weekly {
		t := s.weekStart(time.Now()).AddDate(0, 0, 7)
		resets = &t
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"board": key, "entries": entries, "me": me, "resetsAt": resets, "total": len(all),
	})
}

func (s *Server) mountRankingRoutes(r chi.Router) {
	r.With(s.requireAuth).Get("/rankings", s.handleRankings)
}
