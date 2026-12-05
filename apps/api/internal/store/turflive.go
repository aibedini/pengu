package store

import (
	"errors"

	"context"
	"fmt"
	"github.com/jackc/pgx/v5"
)

// LiveDistrict is one district's running tally on a fight night.
type LiveDistrict struct {
	DistrictID int    `json:"districtId"`
	Name       string `json:"name"`
	Fighters   int    `json:"fighters"`
	FrontLine  int    `json:"frontLine"`
	Fought     int    `json:"fought"`
	Wins       int    `json:"wins"`
	Draws      int    `json:"draws"`
	Losses     int    `json:"losses"`
	// Weight is the weighted tally (front line counts double) in milli:
	// win 1000, draw 600, loss 300. Same numbers the pot is shared by.
	Weight int64 `json:"weightMilli"`
}

// TurfLive is a snapshot of the latest turf night as fights settle.
type TurfLive struct {
	Night     string         `json:"night"`
	Settled   bool           `json:"settled"`
	Districts []LiveDistrict `json:"districts"`
}

// LatestTurfLive tallies the most recent turf night from settled fights.
// Fights between two members of the same district do not count (they are
// refunded).
func (s *Store) LatestTurfLive(ctx context.Context) (TurfLive, error) {
	var out TurfLive
	out.Districts = []LiveDistrict{}
	var night *string
	if err := s.pool.QueryRow(ctx, `SELECT max(night)::text FROM turf_members`).Scan(&night); err != nil {
		return out, fmt.Errorf("store: turf live night: %w", err)
	}
	if night == nil {
		return out, nil
	}
	out.Night = *night
	if err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM turf_results WHERE night = $1)`, out.Night).Scan(&out.Settled); err != nil {
		return out, err
	}
	rows, err := s.pool.Query(ctx, `
		WITH res AS (
		  SELECT tm.district_id, tm.front_line, fp.result
		    FROM turf_members tm
		    LEFT JOIN fights f ON f.night = tm.night AND f.settled_at IS NOT NULL
		         AND EXISTS (SELECT 1 FROM fight_players x WHERE x.fight_id = f.id AND x.user_id = tm.user_id)
		    LEFT JOIN fight_players fp ON fp.fight_id = f.id AND fp.user_id = tm.user_id
		    LEFT JOIN fight_players op ON op.fight_id = f.id AND op.user_id <> tm.user_id
		    LEFT JOIN turf_members om ON om.night = tm.night AND om.user_id = op.user_id
		   WHERE tm.night = $1 AND (om.district_id IS NULL OR om.district_id <> tm.district_id))
		SELECT d.id, d.name, count(res.district_id),
		       count(*) FILTER (WHERE res.front_line),
		       count(res.result),
		       count(*) FILTER (WHERE res.result = 'WIN'),
		       count(*) FILTER (WHERE res.result = 'DRAW'),
		       count(*) FILTER (WHERE res.result = 'LOSS'),
		       COALESCE(sum((CASE res.result WHEN 'WIN' THEN 1000 WHEN 'DRAW' THEN 600 WHEN 'LOSS' THEN 300 ELSE 0 END)
		                    * (CASE WHEN res.front_line THEN 2 ELSE 1 END)), 0)
		  FROM districts d LEFT JOIN res ON res.district_id = d.id
		 GROUP BY d.id, d.name ORDER BY d.id`, out.Night)
	if err != nil {
		return out, fmt.Errorf("store: turf live: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var d LiveDistrict
		if err := rows.Scan(&d.DistrictID, &d.Name, &d.Fighters, &d.FrontLine, &d.Fought, &d.Wins, &d.Draws, &d.Losses, &d.Weight); err != nil {
			return out, err
		}
		out.Districts = append(out.Districts, d)
	}
	return out, rows.Err()
}

// WeeklyHolder is the district that won the most turf nights in the last
// seven settled nights (ties go to the latest win). ok is false when no
// district won any.
func (s *Store) WeeklyHolder(ctx context.Context) (districtID, nightsWon int, ok bool, err error) {
	err = s.pool.QueryRow(ctx, `
		SELECT district_id, count(*) FROM turf_results
		 WHERE won AND night > (SELECT max(night) FROM turf_results) - 7
		 GROUP BY district_id ORDER BY count(*) DESC, max(night) DESC, district_id LIMIT 1`).Scan(&districtID, &nightsWon)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return 0, 0, false, nil
		}
		return 0, 0, false, fmt.Errorf("store: weekly holder: %w", err)
	}
	return districtID, nightsWon, true, nil
}
