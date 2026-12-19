package httpapi

import (
	"context"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
)

// Hall of fame («تالار افتخار»): the top three of every finished season,
// the players with the most season titles, and a few all-time records.
// Titles from it («قهرمان فصل»، «سکوی فصل») show next to names in chat
// and on profiles. Everything here is read-only and comes from results the
// server already settled.

type fameEntry struct {
	Rank     int    `json:"rank"`
	Username string `json:"username"`
	Value    int64  `json:"value"`
	League   string `json:"league,omitempty"`
}

type fameSeason struct {
	Season   int         `json:"season"`
	ClosedAt time.Time   `json:"closedAt"`
	Top      []fameEntry `json:"top"`
}

// playerTitle is the best title a player holds: champion or podium of
// their latest top-three season.
type playerTitle struct {
	Kind   string `json:"kind"` // champion | podium
	Season int    `json:"season"`
}

func (s *Server) hallRecords(ctx context.Context, sql string) []fameEntry {
	rows, err := s.store.Pool().Query(ctx, sql)
	if err != nil {
		return []fameEntry{}
	}
	defer rows.Close()
	out := []fameEntry{}
	for rows.Next() {
		var e fameEntry
		if rows.Scan(&e.Rank, &e.Username, &e.Value) == nil {
			out = append(out, e)
		}
	}
	return out
}

// GET /hall-of-fame
func (s *Server) handleHallOfFame(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	rows, err := s.store.Pool().Query(ctx, `
		SELECT c.season, c.closed_at, sr.rank, u.username::text, sr.points, sr.league
		  FROM season_closings c
		  JOIN season_rewards sr ON sr.season = c.season AND sr.rank <= 3
		  JOIN users u ON u.id = sr.user_id
		 WHERE c.season > (SELECT COALESCE(max(season), 0) - 12 FROM season_closings)
		 ORDER BY c.season DESC, sr.rank`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	seasons := []fameSeason{}
	for rows.Next() {
		var season int
		var closed time.Time
		var e fameEntry
		var points int
		if err := rows.Scan(&season, &closed, &e.Rank, &e.Username, &points, &e.League); err != nil {
			rows.Close()
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
		e.Value = int64(points)
		if len(seasons) == 0 || seasons[len(seasons)-1].Season != season {
			seasons = append(seasons, fameSeason{Season: season, ClosedAt: closed, Top: []fameEntry{}})
		}
		seasons[len(seasons)-1].Top = append(seasons[len(seasons)-1].Top, e)
	}
	rows.Close()

	active := `JOIN admissions a ON a.user_id = u.id AND a.status = 'ACTIVE'`
	writeJSON(w, http.StatusOK, map[string]any{
		"seasons": seasons,
		"titles": s.hallRecords(ctx, `SELECT rank() OVER (ORDER BY count(*) DESC)::int, u.username::text, count(*)
			FROM season_rewards sr JOIN users u ON u.id = sr.user_id `+active+` WHERE sr.rank = 1
			GROUP BY u.username ORDER BY 3 DESC, 2 LIMIT 10`),
		"bestStreaks": s.hallRecords(ctx, `SELECT rank() OVER (ORDER BY ps.best DESC)::int, u.username::text, ps.best
			FROM player_streaks ps JOIN users u ON u.id = ps.user_id `+active+` WHERE ps.best > 0 ORDER BY ps.best DESC, 2 LIMIT 5`),
		"raidKings": s.hallRecords(ctx, `SELECT rank() OVER (ORDER BY count(*) DESC)::int, u.username::text, count(*)
			FROM raids r JOIN users u ON u.id = r.attacker_id `+active+` WHERE r.won GROUP BY u.username ORDER BY 3 DESC, 2 LIMIT 5`),
		"bossSlayers": s.hallRecords(ctx, `SELECT rank() OVER (ORDER BY sum(bh.damage) DESC)::int, u.username::text, sum(bh.damage)
			FROM boss_hits bh JOIN users u ON u.id = bh.user_id `+active+` GROUP BY u.username ORDER BY 3 DESC, 2 LIMIT 5`),
	})
}

// titlesOf returns the title of each named player who holds one.
func (s *Server) titlesOf(ctx context.Context, usernames []string) map[string]playerTitle {
	out := map[string]playerTitle{}
	if len(usernames) == 0 {
		return out
	}
	rows, err := s.store.Pool().Query(ctx, `
		SELECT DISTINCT ON (u.username) u.username::text, sr.rank, sr.season
		  FROM season_rewards sr JOIN users u ON u.id = sr.user_id
		 WHERE u.username = ANY($1::text[]) AND sr.rank <= 3
		 ORDER BY u.username, sr.season DESC`, usernames)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var name string
		var rank, season int
		if rows.Scan(&name, &rank, &season) == nil {
			kind := "podium"
			if rank == 1 {
				kind = "champion"
			}
			out[name] = playerTitle{Kind: kind, Season: season}
		}
	}
	return out
}

// titleOf is one player's title, nil when none.
func (s *Server) titleOf(ctx context.Context, username string) *playerTitle {
	if t, ok := s.titlesOf(ctx, []string{username})[username]; ok {
		return &t
	}
	return nil
}

// chatLooks is what chat shows next to each sender: frame, name colour and title.
type chatLook struct {
	playerStyle
	Title *playerTitle `json:"title,omitempty"`
}

func (s *Server) chatLooks(ctx context.Context, usernames []string) map[string]chatLook {
	out := map[string]chatLook{}
	seen := map[string]bool{}
	var names []string
	for _, n := range usernames {
		if !seen[n] {
			seen[n] = true
			names = append(names, n)
		}
	}
	if len(names) == 0 {
		return out
	}
	titles := s.titlesOf(ctx, names)
	rows, err := s.store.Pool().Query(ctx, `
		SELECT u.username::text, u.id FROM users u WHERE u.username = ANY($1::text[])`, names)
	if err != nil {
		return out
	}
	ids := map[string]string{}
	for rows.Next() {
		var n, id string
		if rows.Scan(&n, &id) == nil {
			ids[n] = id
		}
	}
	rows.Close()
	for n, id := range ids {
		l := chatLook{playerStyle: s.styleOf(ctx, id)}
		if t, ok := titles[n]; ok {
			t := t
			l.Title = &t
		}
		if l.Frame != nil || l.NameColor != nil || l.Title != nil {
			out[n] = l
		}
	}
	return out
}

func (s *Server) mountHallRoutes(r chi.Router) {
	r.With(s.requireAuth).Get("/hall-of-fame", s.handleHallOfFame)
}
