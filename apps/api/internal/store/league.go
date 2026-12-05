package store

import (
	"context"
	"errors"
	"fmt"
	"math"
	"time"

	"github.com/jackc/pgx/v5"

	"pengu/internal/fight"
	"pengu/internal/match"
)

// GetGlicko returns a fighter's hidden rating, with RD widened for the
// nights since their last rated fight (night = tonight, YYYY-MM-DD).
func (s *Store) GetGlicko(ctx context.Context, userID, night string) (match.Glicko, error) {
	var mmr int
	var rd, vol float64
	var last *time.Time
	err := s.pool.QueryRow(ctx,
		`SELECT mmr, rd, vol, last_night FROM ratings WHERE user_id = $1`, userID).Scan(&mmr, &rd, &vol, &last)
	if errors.Is(err, pgx.ErrNoRows) {
		g := match.NewGlicko()
		g.Rating = float64(BaseMMR)
		return g, nil
	}
	if err != nil {
		return match.Glicko{}, fmt.Errorf("store: get glicko: %w", err)
	}
	g := match.Glicko{Rating: float64(mmr), RD: rd, Vol: vol}
	if last != nil {
		if n, err := time.Parse("2006-01-02", night); err == nil {
			g = g.Idle(int(n.Sub(*last).Hours()/24) - 1)
		}
	}
	return g, nil
}

// SaveGlicko stores a fighter's rating after a fight and counts the result.
func (s *Store) SaveGlicko(ctx context.Context, tx pgx.Tx, userID, night string, g match.Glicko, result string) error {
	var col string
	switch result {
	case "WIN":
		col = "wins"
	case "LOSS":
		col = "losses"
	default:
		col = "draws"
	}
	// col is one of three fixed column names chosen above — never user input.
	_, err := tx.Exec(ctx,
		`INSERT INTO ratings (user_id, mmr, rd, vol, last_night, `+col+`, updated_at) VALUES ($1, $2, $3, $4, $5, 1, now())
		 ON CONFLICT (user_id) DO UPDATE
		 SET mmr = $2, rd = $3, vol = $4, last_night = $5, `+col+` = ratings.`+col+` + 1, updated_at = now()`,
		userID, int(math.Round(g.Rating)), g.RD, g.Vol, night,
	)
	if err != nil {
		return fmt.Errorf("store: save glicko: %w", err)
	}
	return nil
}

// AddLeaguePoints applies a league change for a season. A fighter's first
// fight of a season starts from half of their previous season's points.
func (s *Store) AddLeaguePoints(ctx context.Context, tx pgx.Tx, season int, userID string, delta int, result string) error {
	w, l, d := 0, 0, 0
	switch result {
	case "WIN":
		w = 1
	case "LOSS":
		l = 1
	default:
		d = 1
	}
	_, err := tx.Exec(ctx, `
		INSERT INTO season_standings (season, user_id, points, wins, losses, draws)
		VALUES ($1, $2, GREATEST(0, COALESCE((SELECT points / 2 FROM season_standings WHERE season = $1 - 1 AND user_id = $2), 0) + $3), $4, $5, $6)
		ON CONFLICT (season, user_id) DO UPDATE
		SET points = GREATEST(0, season_standings.points + $3),
		    wins = season_standings.wins + $4, losses = season_standings.losses + $5,
		    draws = season_standings.draws + $6, updated_at = now()`,
		season, userID, delta, w, l, d)
	if err != nil {
		return fmt.Errorf("store: league points: %w", err)
	}
	return nil
}

// Standing is one fighter's row in a season.
type Standing struct {
	UserID   string `json:"-"`
	Username string `json:"username"`
	Points   int    `json:"points"`
	Wins     int    `json:"wins"`
	Losses   int    `json:"losses"`
	Draws    int    `json:"draws"`
	Rank     int    `json:"rank"`
}

// SeasonStanding returns the user's standing (carrying half of last
// season's points when they have not fought this season yet) and their
// rank among fighters with at least 900 points (CITY), 0 when below.
func (s *Store) SeasonStanding(ctx context.Context, season int, userID string) (Standing, int, error) {
	var st Standing
	err := s.pool.QueryRow(ctx, `
		SELECT COALESCE(cur.points, (SELECT points / 2 FROM season_standings WHERE season = $1 - 1 AND user_id = $2), 0),
		       COALESCE(cur.wins, 0), COALESCE(cur.losses, 0), COALESCE(cur.draws, 0)
		  FROM (SELECT 1) one
		  LEFT JOIN season_standings cur ON cur.season = $1 AND cur.user_id = $2`, season, userID,
	).Scan(&st.Points, &st.Wins, &st.Losses, &st.Draws)
	if err != nil {
		return Standing{}, 0, fmt.Errorf("store: season standing: %w", err)
	}
	if err := s.pool.QueryRow(ctx,
		`SELECT 1 + count(*) FROM season_standings WHERE season = $1 AND points > $2`, season, st.Points).Scan(&st.Rank); err != nil {
		return Standing{}, 0, err
	}
	cityRank := 0
	if st.Points >= 900 {
		cityRank = st.Rank
	}
	return st, cityRank, nil
}

// SeasonTop lists the top n of a season.
func (s *Store) SeasonTop(ctx context.Context, season, n int) ([]Standing, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT ss.user_id::text, u.username::text, ss.points, ss.wins, ss.losses, ss.draws
		  FROM season_standings ss JOIN users u ON u.id = ss.user_id
		 WHERE ss.season = $1 ORDER BY ss.points DESC, ss.wins DESC, u.username LIMIT $2`, season, n)
	if err != nil {
		return nil, fmt.Errorf("store: season top: %w", err)
	}
	defer rows.Close()
	out := []Standing{}
	for rows.Next() {
		var st Standing
		if err := rows.Scan(&st.UserID, &st.Username, &st.Points, &st.Wins, &st.Losses, &st.Draws); err != nil {
			return nil, err
		}
		st.Rank = len(out) + 1
		out = append(out, st)
	}
	return out, rows.Err()
}

// RatedFights counts a fighter's settled night fights (practice included).
func (s *Store) RatedFights(ctx context.Context, userID string) (int, error) {
	var n int
	err := s.pool.QueryRow(ctx,
		`SELECT COALESCE((SELECT wins + losses + draws FROM ratings WHERE user_id = $1), 0)`, userID).Scan(&n)
	return n, err
}

// LockPractice locks a new fighter into tonight as a practice fighter (no
// stake). Returns true the first time.
func (s *Store) LockPractice(ctx context.Context, userID, night string) (bool, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	tag, err := tx.Exec(ctx,
		`INSERT INTO night_practice (night, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, night, userID)
	if err != nil {
		return false, fmt.Errorf("store: lock practice: %w", err)
	}
	if err := s.InsertLoadoutLock(ctx, tx, userID, night); err != nil {
		return false, err
	}
	return tag.RowsAffected() == 1, tx.Commit(ctx)
}

// PracticePlayers is the set of practice fighters for a night.
func (s *Store) PracticePlayers(ctx context.Context, night string) (map[string]bool, error) {
	rows, err := s.pool.Query(ctx, `SELECT user_id::text FROM night_practice WHERE night = $1`, night)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out[id] = true
	}
	return out, rows.Err()
}

// IsPractice reports whether the user fights tonight as a practice fighter.
func (s *Store) IsPractice(ctx context.Context, night, userID string) (bool, error) {
	var ok bool
	err := s.pool.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM night_practice WHERE night = $1 AND user_id = $2)`, night, userID).Scan(&ok)
	return ok, err
}

// UseDailyTicket spends one of today's tickets of a kind ("street" or
// "sandbox"); ok=false when the day's max is used up. Returns tickets used.
func (s *Store) UseDailyTicket(ctx context.Context, userID, day, kind string, max int) (used int, ok bool, err error) {
	if kind != "street" && kind != "sandbox" {
		return 0, false, fmt.Errorf("store: unknown ticket %q", kind)
	}
	// kind is one of two fixed column names checked above — never user input.
	err = s.pool.QueryRow(ctx, `
		INSERT INTO battle_daily_usage (user_id, day, `+kind+`) VALUES ($1, $2, 1)
		ON CONFLICT (user_id, day) DO UPDATE SET `+kind+` = battle_daily_usage.`+kind+` + 1
		WHERE battle_daily_usage.`+kind+` < $3
		RETURNING `+kind, userID, day, max).Scan(&used)
	if errors.Is(err, pgx.ErrNoRows) {
		return max, false, nil
	}
	if err != nil {
		return 0, false, fmt.Errorf("store: daily ticket: %w", err)
	}
	return used, true, nil
}

// DailyUsage returns today's used street and sandbox tickets.
func (s *Store) DailyUsage(ctx context.Context, userID, day string) (street, sandbox int, err error) {
	err = s.pool.QueryRow(ctx,
		`SELECT COALESCE((SELECT street FROM battle_daily_usage WHERE user_id = $1 AND day = $2), 0),
		        COALESCE((SELECT sandbox FROM battle_daily_usage WHERE user_id = $1 AND day = $2), 0)`,
		userID, day).Scan(&street, &sandbox)
	return street, sandbox, err
}

// Ghost is another fighter's saved build used as a street opponent.
type Ghost struct {
	UserID   string
	Username string
	Level    int
	Build    fight.Build
}

// PickGhost picks a random other fighter with a saved build within 3
// levels (found=false when there is none).
func (s *Store) PickGhost(ctx context.Context, userID string, level int) (Ghost, bool, error) {
	var g Ghost
	err := s.pool.QueryRow(ctx, `
		SELECT fb.user_id::text, u.username::text, COALESCE(ps.level, 1)
		  FROM fight_builds fb
		  JOIN users u ON u.id = fb.user_id
		  LEFT JOIN player_stats ps ON ps.user_id = fb.user_id
		 WHERE fb.user_id <> $1 AND abs(COALESCE(ps.level, 1) - $2) <= 3
		 ORDER BY random() LIMIT 1`, userID, level).Scan(&g.UserID, &g.Username, &g.Level)
	if errors.Is(err, pgx.ErrNoRows) {
		return Ghost{}, false, nil
	}
	if err != nil {
		return Ghost{}, false, fmt.Errorf("store: pick ghost: %w", err)
	}
	b, _, err := s.GetFightBuild(ctx, g.UserID)
	if err != nil {
		return Ghost{}, false, err
	}
	g.Build = b
	return g, true, nil
}

// StreetFightRow is a finished street fight.
type StreetFightRow struct {
	ID          string    `json:"id"`
	GhostName   string    `json:"ghostName"`
	Result      string    `json:"result"`
	Fish        int       `json:"fish"`
	XP          int       `json:"xp"`
	CreatedAt   time.Time `json:"createdAt"`
	GhostUserID *string   `json:"-"`
}

// InsertStreetFight records a street fight inside the caller's tx.
func (s *Store) InsertStreetFight(ctx context.Context, tx pgx.Tx, userID string, ghostUserID *string, ghostName, day, result string, seed int64, inputs map[string]any, fish, xp int) (string, error) {
	var id string
	err := tx.QueryRow(ctx, `
		INSERT INTO street_fights (user_id, ghost_user_id, ghost_name, day, result, seed, inputs, fish, xp)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id::text`,
		userID, ghostUserID, ghostName, day, result, seed, inputs, fish, xp).Scan(&id)
	if err != nil {
		return "", fmt.Errorf("store: insert street fight: %w", err)
	}
	return id, nil
}

// RecentStreetFights lists the user's last n street fights.
func (s *Store) RecentStreetFights(ctx context.Context, userID string, n int) ([]StreetFightRow, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id::text, ghost_name, result, fish, xp, created_at FROM street_fights
		 WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`, userID, n)
	if err != nil {
		return nil, fmt.Errorf("store: street fights: %w", err)
	}
	defer rows.Close()
	out := []StreetFightRow{}
	for rows.Next() {
		var r StreetFightRow
		if err := rows.Scan(&r.ID, &r.GhostName, &r.Result, &r.Fish, &r.XP, &r.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// FightCounts returns a fighter's settled night fights and street fights
// (for the card unlock ladder).
func (s *Store) FightCounts(ctx context.Context, userID string) (night, street int, err error) {
	err = s.pool.QueryRow(ctx, `
		SELECT (SELECT count(*) FROM fight_players WHERE user_id = $1 AND result IS NOT NULL),
		       (SELECT count(*) FROM street_fights WHERE user_id = $1)`, userID).Scan(&night, &street)
	return night, street, err
}
