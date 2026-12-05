package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// DistrictOf returns the district a player's hideout sits in, or 0 when the
// player has no hideout yet.
func (s *Store) DistrictOf(ctx context.Context, q pgx.Tx, userID string) (int, error) {
	var id int
	err := q.QueryRow(ctx, `SELECT district_id FROM hideouts WHERE user_id = $1 AND is_home`, userID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, nil
	}
	if err != nil {
		return 0, fmt.Errorf("store: district of: %w", err)
	}
	return id, nil
}

// TurfMoveGrace is how long after moving district a family does not count
// for its new district's turf war (stops a rush onto the winning side).
const TurfMoveGrace = 48 * time.Hour

// DistrictForTurf is the district the player may fight for at a lock at
// `at`: their home district, or 0 when they have none or moved within
// TurfMoveGrace.
func (s *Store) DistrictForTurf(ctx context.Context, q pgx.Tx, userID string, at time.Time) (int, error) {
	var id int
	var changed *time.Time
	err := q.QueryRow(ctx, `SELECT district_id, district_changed_at FROM hideouts WHERE user_id = $1 AND is_home`, userID).Scan(&id, &changed)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, nil
	}
	if err != nil {
		return 0, fmt.Errorf("store: district for turf: %w", err)
	}
	if changed != nil && at.Sub(*changed) < TurfMoveGrace {
		return 0, nil
	}
	return id, nil
}

// SetFrontLine marks the night's front-line fighters.
func (s *Store) SetFrontLine(ctx context.Context, night string, userIDs []string) error {
	if len(userIDs) == 0 {
		return nil
	}
	_, err := s.pool.Exec(ctx,
		`UPDATE turf_members SET front_line = true WHERE night = $1 AND user_id = ANY($2)`, night, userIDs)
	return err
}

// DistrictShares returns each district's share of the fighters enlisted
// on the latest turf night (empty when nobody fought yet).
func (s *Store) DistrictShares(ctx context.Context) (map[int]float64, int, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT district_id, count(*) FROM turf_members
		 WHERE night = (SELECT max(night) FROM turf_members) GROUP BY district_id`)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	counts := map[int]int{}
	total := 0
	for rows.Next() {
		var d, n int
		if err := rows.Scan(&d, &n); err != nil {
			return nil, 0, err
		}
		counts[d] = n
		total += n
	}
	out := map[int]float64{}
	for d, n := range counts {
		out[d] = float64(n) / float64(total)
	}
	return out, total, rows.Err()
}

// InsertTurfMember freezes a player's team for the night. Idempotent.
func (s *Store) InsertTurfMember(ctx context.Context, tx pgx.Tx, night, userID string, districtID int, stake int64) error {
	_, err := tx.Exec(ctx,
		`INSERT INTO turf_members (night, user_id, district_id, stake) VALUES ($1, $2, $3, $4)
		 ON CONFLICT (night, user_id) DO NOTHING`, night, userID, districtID, stake)
	if err != nil {
		return fmt.Errorf("store: turf member: %w", err)
	}
	return nil
}

// TurfMember is one fighter's turf entry for a night.
type TurfMember struct {
	UserID     string
	DistrictID int
	Stake      int64
	Outcome    *string
	FightRes   *string // WIN/LOSS/DRAW from tonight's settled fight, nil if none
	// OppDistrict is the district tonight's opponent fought for (nil when
	// the opponent had no turf entry).
	OppDistrict *int
	FrontLine   bool
}

// TurfMembers lists the night's turf entries with each player's settled
// fight result (if any).
func (s *Store) TurfMembers(ctx context.Context, night string) ([]TurfMember, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT tm.user_id, tm.district_id, tm.stake, tm.outcome,
		       (SELECT fp.result FROM fight_players fp JOIN fights f ON f.id = fp.fight_id
		         WHERE f.night = tm.night AND fp.user_id = tm.user_id AND fp.result IS NOT NULL LIMIT 1),
		       (SELECT om.district_id FROM fight_players fp
		          JOIN fights f ON f.id = fp.fight_id
		          JOIN fight_players op ON op.fight_id = fp.fight_id AND op.user_id <> fp.user_id
		          JOIN turf_members om ON om.night = tm.night AND om.user_id = op.user_id
		         WHERE f.night = tm.night AND fp.user_id = tm.user_id AND fp.result IS NOT NULL LIMIT 1)
		  , tm.front_line
		  FROM turf_members tm WHERE tm.night = $1 ORDER BY tm.user_id`, night)
	if err != nil {
		return nil, fmt.Errorf("store: turf members: %w", err)
	}
	defer rows.Close()
	var out []TurfMember
	for rows.Next() {
		var m TurfMember
		if err := rows.Scan(&m.UserID, &m.DistrictID, &m.Stake, &m.Outcome, &m.FightRes, &m.OppDistrict, &m.FrontLine); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// SetTurfOutcome records a member's outcome. Idempotent.
func (s *Store) SetTurfOutcome(ctx context.Context, tx pgx.Tx, night, userID, outcome string, payout int64) error {
	_, err := tx.Exec(ctx,
		`UPDATE turf_members SET outcome = $3, payout = $4 WHERE night = $1 AND user_id = $2`,
		night, userID, outcome, payout)
	return err
}

// TurfResult is one district's standing for a night.
type TurfResult struct {
	Night        string    `json:"night"`
	DistrictID   int       `json:"districtId"`
	DistrictName string    `json:"districtName"`
	Fighters     int       `json:"fighters"`
	Wins         int       `json:"wins"`
	Draws        int       `json:"draws"`
	Losses       int       `json:"losses"`
	ScoreMilli   int       `json:"scoreMilli"`
	Rank         int       `json:"rank"`
	Won          bool      `json:"won"`
	Pot          int64     `json:"pot"`
	PayoutEach   int64     `json:"payoutEach"`
	SettledAt    time.Time `json:"settledAt"`
}

// InsertTurfResults writes a night's standings once.
func (s *Store) InsertTurfResults(ctx context.Context, night string, rs []TurfResult) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	for _, r := range rs {
		if _, err := tx.Exec(ctx, `
			INSERT INTO turf_results (night, district_id, fighters, wins, draws, losses, score_milli, rank, won, pot, payout_each)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (night, district_id) DO NOTHING`,
			night, r.DistrictID, r.Fighters, r.Wins, r.Draws, r.Losses, r.ScoreMilli, r.Rank, r.Won, r.Pot, r.PayoutEach); err != nil {
			return fmt.Errorf("store: turf result: %w", err)
		}
	}
	return tx.Commit(ctx)
}

// LatestTurfResults returns the standings of the most recent settled night.
func (s *Store) LatestTurfResults(ctx context.Context) ([]TurfResult, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT tr.night::text, tr.district_id, d.name, tr.fighters, tr.wins, tr.draws, tr.losses,
		       tr.score_milli, tr.rank, tr.won, tr.pot, tr.payout_each, tr.settled_at
		  FROM turf_results tr JOIN districts d ON d.id = tr.district_id
		 WHERE tr.night = (SELECT max(night) FROM turf_results)
		 ORDER BY tr.rank, tr.district_id`)
	if err != nil {
		return nil, fmt.Errorf("store: latest turf: %w", err)
	}
	defer rows.Close()
	out := []TurfResult{}
	for rows.Next() {
		var r TurfResult
		if err := rows.Scan(&r.Night, &r.DistrictID, &r.DistrictName, &r.Fighters, &r.Wins, &r.Draws, &r.Losses,
			&r.ScoreMilli, &r.Rank, &r.Won, &r.Pot, &r.PayoutEach, &r.SettledAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// DistrictStanding is a district's long-run record for the city map.
type DistrictStanding struct {
	ID            int    `json:"id"`
	Name          string `json:"name"`
	Racket        string `json:"racket"`
	X             int    `json:"x"`
	Y             int    `json:"y"`
	Families      int    `json:"families"`
	NightsWon     int    `json:"nightsWon"`
	LockedTonight int    `json:"lockedTonight"`
}

// DistrictStandings lists every district with family count, nights won and
// tonight's locked fighters.
func (s *Store) DistrictStandings(ctx context.Context, night string) ([]DistrictStanding, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT d.id, d.name, d.racket, d.x, d.y,
		       (SELECT count(*) FROM hideouts h WHERE h.district_id = d.id AND h.is_home),
		       (SELECT count(*) FROM turf_results tr WHERE tr.district_id = d.id AND tr.won),
		       (SELECT count(*) FROM turf_members tm WHERE tm.district_id = d.id AND tm.night = $1)
		  FROM districts d ORDER BY d.id`, night)
	if err != nil {
		return nil, fmt.Errorf("store: district standings: %w", err)
	}
	defer rows.Close()
	out := []DistrictStanding{}
	for rows.Next() {
		var d DistrictStanding
		if err := rows.Scan(&d.ID, &d.Name, &d.Racket, &d.X, &d.Y, &d.Families, &d.NightsWon, &d.LockedTonight); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

// MyTurf is a player's latest turf entry.
type MyTurf struct {
	Night      string  `json:"night"`
	DistrictID int     `json:"districtId"`
	Stake      int64   `json:"stake"`
	Outcome    *string `json:"outcome"`
	Payout     int64   `json:"payout"`
}

// LatestTurfFor returns the player's most recent turf entry, if any.
func (s *Store) LatestTurfFor(ctx context.Context, userID string) (*MyTurf, error) {
	var m MyTurf
	err := s.pool.QueryRow(ctx, `
		SELECT night::text, district_id, stake, outcome, payout FROM turf_members
		 WHERE user_id = $1 ORDER BY night DESC LIMIT 1`, userID).
		Scan(&m.Night, &m.DistrictID, &m.Stake, &m.Outcome, &m.Payout)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("store: my turf: %w", err)
	}
	return &m, nil
}
