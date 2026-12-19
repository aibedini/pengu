package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"pengu/internal/league"
)

// SeasonReward is one fighter's end-of-season reward.
type SeasonReward struct {
	Season    int        `json:"season"`
	League    string     `json:"league"`
	Division  int        `json:"division"`
	Rank      int        `json:"rank"`
	Points    int        `json:"points"`
	Fish      int64      `json:"fish"`
	XP        int        `json:"xp"`
	Badge     string     `json:"badge"`
	ClaimedAt *time.Time `json:"claimedAt"`
}

// ErrRewardClaimed: no unclaimed reward for that season.
var ErrRewardClaimed = errors.New("store: no unclaimed season reward")

// CloseSeason writes every qualifying fighter's reward for a finished
// season, exactly once (the closing row and the rewards share one
// transaction). Returns the user ids rewarded; nil when already closed.
func (s *Store) CloseSeason(ctx context.Context, season int) ([]string, error) {
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	tag, err := tx.Exec(ctx, `INSERT INTO season_closings (season, rewards) VALUES ($1, 0) ON CONFLICT DO NOTHING`, season)
	if err != nil {
		return nil, fmt.Errorf("store: close season: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return nil, nil
	}
	rows, err := tx.Query(ctx, `
		SELECT ss.user_id::text, ss.points, ss.wins + ss.losses + ss.draws
		  FROM season_standings ss JOIN users u ON u.id = ss.user_id
		 WHERE ss.season = $1 ORDER BY ss.points DESC, ss.wins DESC, u.username`, season)
	if err != nil {
		return nil, fmt.Errorf("store: season final table: %w", err)
	}
	type row struct {
		user           string
		points, fights int
	}
	var all []row
	for rows.Next() {
		var r row
		if err := rows.Scan(&r.user, &r.points, &r.fights); err != nil {
			rows.Close()
			return nil, err
		}
		all = append(all, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	var paid []string
	for i, r := range all {
		rank := i + 1
		cityRank := 0
		if r.points >= 3*league.LeaguePoints {
			cityRank = rank
		}
		p := league.Place(r.points, cityRank)
		rw, ok := league.SeasonReward(p, rank, r.fights)
		if !ok {
			continue
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO season_rewards (season, user_id, league, division, rank, points, fish, xp, badge)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
			season, r.user, p.League, p.Division, rank, r.points, rw.Fish, rw.XP, rw.Badge); err != nil {
			return nil, fmt.Errorf("store: season reward: %w", err)
		}
		// The season's champion gets a frame no one can buy.
		if rank == 1 {
			if _, err := tx.Exec(ctx, `INSERT INTO player_cosmetics (user_id, key, source) VALUES ($1, 'frame_champion', 'season') ON CONFLICT DO NOTHING`, r.user); err != nil {
				return nil, fmt.Errorf("store: champion frame: %w", err)
			}
		}
		paid = append(paid, r.user)
	}
	if _, err := tx.Exec(ctx, `UPDATE season_closings SET rewards = $2 WHERE season = $1`, season, len(paid)); err != nil {
		return nil, err
	}
	return paid, tx.Commit(ctx)
}

// LastClosedSeason returns the highest closed season, 0 when none.
func (s *Store) LastClosedSeason(ctx context.Context) (int, error) {
	var n int
	err := s.pool.QueryRow(ctx, `SELECT COALESCE(max(season), 0) FROM season_closings`).Scan(&n)
	return n, err
}

// SeasonRewards lists a fighter's rewards (badges), newest first.
func (s *Store) SeasonRewards(ctx context.Context, userID string) ([]SeasonReward, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT season, league, division, rank, points, fish, xp, badge, claimed_at
		  FROM season_rewards WHERE user_id = $1 ORDER BY season DESC`, userID)
	if err != nil {
		return nil, fmt.Errorf("store: season rewards: %w", err)
	}
	defer rows.Close()
	out := []SeasonReward{}
	for rows.Next() {
		var r SeasonReward
		if err := rows.Scan(&r.Season, &r.League, &r.Division, &r.Rank, &r.Points, &r.Fish, &r.XP, &r.Badge, &r.ClaimedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// ClaimSeasonReward marks a reward claimed inside the caller's transaction
// and returns it; the caller pays fish and XP in the same transaction.
func (s *Store) ClaimSeasonReward(ctx context.Context, tx pgx.Tx, userID string, season int) (SeasonReward, error) {
	var r SeasonReward
	err := tx.QueryRow(ctx, `
		UPDATE season_rewards SET claimed_at = now()
		 WHERE season = $1 AND user_id = $2 AND claimed_at IS NULL
		 RETURNING season, league, division, rank, points, fish, xp, badge, claimed_at`, season, userID).
		Scan(&r.Season, &r.League, &r.Division, &r.Rank, &r.Points, &r.Fish, &r.XP, &r.Badge, &r.ClaimedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return r, ErrRewardClaimed
	}
	return r, err
}
