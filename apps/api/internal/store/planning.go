package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"

	"pengu/internal/fight"
)

// NightPair is one fixed matchup for a night.
type NightPair struct {
	UserA string
	UserB string
}

// InsertNightPairs stores the night's pairs and stamps paired_at, once.
// Returns false when the night was already paired.
func (s *Store) InsertNightPairs(ctx context.Context, night string, pairs []NightPair) (bool, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	tag, err := tx.Exec(ctx,
		`UPDATE night_runs SET paired_at = now() WHERE night = $1 AND paired_at IS NULL`, night)
	if err != nil {
		return false, fmt.Errorf("store: mark paired: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return false, nil
	}
	for _, p := range pairs {
		if _, err := tx.Exec(ctx,
			`INSERT INTO night_pairs (night, user_a, user_b) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
			night, p.UserA, p.UserB); err != nil {
			return false, fmt.Errorf("store: insert pair: %w", err)
		}
	}
	return true, tx.Commit(ctx)
}

// NightPairs lists a night's fixed pairs (empty when not paired yet).
func (s *Store) NightPairs(ctx context.Context, night string) ([]NightPair, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT user_a::text, user_b::text FROM night_pairs WHERE night = $1 ORDER BY user_a`, night)
	if err != nil {
		return nil, fmt.Errorf("store: night pairs: %w", err)
	}
	defer rows.Close()
	out := []NightPair{}
	for rows.Next() {
		var p NightPair
		if err := rows.Scan(&p.UserA, &p.UserB); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// IsNightPaired reports whether pairing already ran for the night.
func (s *Store) IsNightPaired(ctx context.Context, night string) (bool, error) {
	var paired bool
	err := s.pool.QueryRow(ctx,
		`SELECT paired_at IS NOT NULL FROM night_runs WHERE night = $1`, night).Scan(&paired)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return paired, err
}

// OpponentOf returns the user's opponent for the night.
func (s *Store) OpponentOf(ctx context.Context, night, userID string) (string, error) {
	var opp string
	err := s.pool.QueryRow(ctx, `
		SELECT CASE WHEN user_a = $2 THEN user_b ELSE user_a END::text
		  FROM night_pairs WHERE night = $1 AND (user_a = $2 OR user_b = $2)`, night, userID).Scan(&opp)
	return opp, err
}

// FreezeNightBuild stores the build a fighter takes into the night, once.
func (s *Store) FreezeNightBuild(ctx context.Context, night, userID string, b fight.Build) error {
	_, err := s.pool.Exec(ctx,
		`INSERT INTO night_builds (night, user_id, build) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
		night, userID, b)
	if err != nil {
		return fmt.Errorf("store: freeze build: %w", err)
	}
	return nil
}

// MarkBuildsFrozen stamps the night's build lock.
func (s *Store) MarkBuildsFrozen(ctx context.Context, night string) error {
	_, err := s.pool.Exec(ctx,
		`UPDATE night_runs SET builds_frozen_at = COALESCE(builds_frozen_at, now()) WHERE night = $1`, night)
	return err
}

// NightBuild returns the frozen build of a fighter (found=false if none).
func (s *Store) NightBuild(ctx context.Context, night, userID string) (b fight.Build, found bool, err error) {
	var raw []byte
	err = s.pool.QueryRow(ctx,
		`SELECT build FROM night_builds WHERE night = $1 AND user_id = $2`, night, userID).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return fight.Build{}, false, nil
	}
	if err != nil {
		return fight.Build{}, false, err
	}
	if err := json.Unmarshal(raw, &b); err != nil {
		return fight.Build{}, false, err
	}
	b.UserID = userID
	return b, true, nil
}

// UpcomingPairedNight returns the night the user is paired for whose run
// has not completed yet (pgx.ErrNoRows when none).
func (s *Store) UpcomingPairedNight(ctx context.Context, userID string) (string, error) {
	var night string
	err := s.pool.QueryRow(ctx, `
		SELECT np.night::text FROM night_pairs np
		  JOIN night_runs nr ON nr.night = np.night
		 WHERE (np.user_a = $1 OR np.user_b = $1) AND nr.completed_at IS NULL
		 ORDER BY np.night DESC LIMIT 1`, userID).Scan(&night)
	return night, err
}

// PublicProfile is what another player may see about a fighter.
type PublicProfile struct {
	UserID       string
	Username     string
	Level        int
	MMR          int
	DistrictID   int
	DistrictName string
}

// GetPublicProfile loads a fighter's public card.
func (s *Store) GetPublicProfile(ctx context.Context, userID string) (PublicProfile, error) {
	var p PublicProfile
	err := s.pool.QueryRow(ctx, `
		SELECT u.id::text, u.username::text, COALESCE(ps.level, 1),
		       COALESCE((SELECT mmr FROM ratings r WHERE r.user_id = u.id), COALESCE(ps.mmr, 1000)),
		       COALESCE(d.id, 0), COALESCE(d.name, '')
		  FROM users u
		  LEFT JOIN player_stats ps ON ps.user_id = u.id
		  LEFT JOIN hideouts h ON h.user_id = u.id AND h.is_home
		  LEFT JOIN districts d ON d.id = h.district_id
		 WHERE u.id = $1`, userID).Scan(&p.UserID, &p.Username, &p.Level, &p.MMR, &p.DistrictID, &p.DistrictName)
	return p, err
}

// RecentPlans returns the card plans a fighter used in their last n
// settled fights, newest first.
func (s *Store) RecentPlans(ctx context.Context, userID string, n int) ([][3]fight.Card, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT CASE WHEN fp.side = 'PLAYER' THEN f.inputs->'player'->'plan' ELSE f.inputs->'opponent'->'plan' END
		  FROM fight_players fp JOIN fights f ON f.id = fp.fight_id
		 WHERE fp.user_id = $1 AND f.settled_at IS NOT NULL AND f.inputs IS NOT NULL
		 ORDER BY f.night DESC LIMIT $2`, userID, n)
	if err != nil {
		return nil, fmt.Errorf("store: recent plans: %w", err)
	}
	defer rows.Close()
	out := [][3]fight.Card{}
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var plan [3]fight.Card
		if json.Unmarshal(raw, &plan) == nil {
			out = append(out, plan)
		}
	}
	return out, rows.Err()
}

// TeamPair is one matchup of a district's fighters for the night.
type TeamPair struct {
	Username         string `json:"username"`
	OpponentName     string `json:"opponentName"`
	OpponentDistrict string `json:"opponentDistrict"`
}

// DistrictPairs lists tonight's matchups of every fighter enlisted for a
// district (for the team's planning board).
func (s *Store) DistrictPairs(ctx context.Context, night string, districtID int) ([]TeamPair, error) {
	rows, err := s.pool.Query(ctx, `
		WITH p AS (
		  SELECT user_a AS me, user_b AS opp FROM night_pairs WHERE night = $1
		  UNION ALL
		  SELECT user_b, user_a FROM night_pairs WHERE night = $1
		)
		SELECT um.username::text, uo.username::text, COALESCE(d.name, '')
		  FROM p
		  JOIN turf_members tm ON tm.night = $1 AND tm.user_id = p.me AND tm.district_id = $2
		  JOIN users um ON um.id = p.me
		  JOIN users uo ON uo.id = p.opp
		  LEFT JOIN turf_members tmo ON tmo.night = $1 AND tmo.user_id = p.opp
		  LEFT JOIN districts d ON d.id = tmo.district_id
		 ORDER BY um.username`, night, districtID)
	if err != nil {
		return nil, fmt.Errorf("store: district pairs: %w", err)
	}
	defer rows.Close()
	out := []TeamPair{}
	for rows.Next() {
		var tp TeamPair
		if err := rows.Scan(&tp.Username, &tp.OpponentName, &tp.OpponentDistrict); err != nil {
			return nil, err
		}
		out = append(out, tp)
	}
	return out, rows.Err()
}

// GetFightAnalysis returns a cached analysis (found=false if none).
func (s *Store) GetFightAnalysis(ctx context.Context, fightID, userID string) (json.RawMessage, bool, error) {
	var raw []byte
	err := s.pool.QueryRow(ctx,
		`SELECT data FROM fight_analyses WHERE fight_id = $1 AND user_id = $2`, fightID, userID).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, false, nil
	}
	return raw, err == nil, err
}

// SaveFightAnalysis caches an analysis.
func (s *Store) SaveFightAnalysis(ctx context.Context, fightID, userID string, data any) error {
	_, err := s.pool.Exec(ctx,
		`INSERT INTO fight_analyses (fight_id, user_id, data) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
		fightID, userID, data)
	return err
}

// HasPendingFrozenBuild reports whether the user's build is frozen for a
// night that has not run yet (the build lock passed).
func (s *Store) HasPendingFrozenBuild(ctx context.Context, userID string) (bool, error) {
	var ok bool
	err := s.pool.QueryRow(ctx, `
		SELECT EXISTS (SELECT 1 FROM night_builds nb JOIN night_runs nr ON nr.night = nb.night
		                WHERE nb.user_id = $1 AND nr.completed_at IS NULL)`, userID).Scan(&ok)
	return ok, err
}

// TurfDistrictTonight is the district the user enlisted for (0 if none).
func (s *Store) TurfDistrictTonight(ctx context.Context, night, userID string) (int, error) {
	var d int
	err := s.pool.QueryRow(ctx,
		`SELECT district_id FROM turf_members WHERE night = $1 AND user_id = $2`, night, userID).Scan(&d)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, nil
	}
	return d, err
}
