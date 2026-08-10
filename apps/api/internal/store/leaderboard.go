package store

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

const currentStreakJoin = `
	LEFT JOIN LATERAL (
	  SELECT COALESCE(
	    MIN(recent.seq) FILTER (WHERE recent.result <> 'WIN') - 1,
	    COUNT(*)
	  )::int AS streak
	  FROM (
	    SELECT fp.result,
	           ROW_NUMBER() OVER (ORDER BY f.settled_at DESC, f.id DESC) AS seq
	    FROM fight_players fp
	    JOIN fights f ON f.id = fp.fight_id
	    WHERE fp.user_id = ps.user_id AND f.settled_at IS NOT NULL
	  ) recent
	) ws ON true`

type LeaderboardRow struct {
	Rank         int
	UserID       string
	Username     string
	Rating       int
	Level        int
	Wins         int
	Losses       int
	Draws        int
	Streak       int
	CombatRating int
	LastFightID  *string
}

func (s *Store) Leaderboard(ctx context.Context, period string, limit int, currentUserID string) ([]LeaderboardRow, error) {
	switch period {
	case "weekly":
		return s.leaderboardWeekly(ctx, limit)
	case "streak":
		return s.leaderboardStreak(ctx, limit)
	default:
		return s.leaderboardGlobal(ctx, limit)
	}
}

func (s *Store) leaderboardGlobal(ctx context.Context, limit int) ([]LeaderboardRow, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT ROW_NUMBER() OVER (ORDER BY ps.mmr DESC, ps.user_id)::int,
		 u.id, u.username::text, ps.mmr, ps.level,
		 COALESCE(fs.wins,0), COALESCE(fs.losses,0), COALESCE(fs.draws,0),
		 COALESCE(ws.streak,0), ps.combat_rating, fs.last_fight_id
		 FROM player_stats ps
		 JOIN users u ON u.id = ps.user_id
		 JOIN admissions a ON a.user_id = ps.user_id AND a.status = 'ACTIVE'
		 LEFT JOIN LATERAL (
		   SELECT count(*) FILTER (WHERE fp.result='WIN') as wins,
		          count(*) FILTER (WHERE fp.result='LOSS') as losses,
		          count(*) FILTER (WHERE fp.result='DRAW') as draws,
		          (SELECT f2.id FROM fights f2 JOIN fight_players fp2 ON fp2.fight_id = f2.id AND fp2.user_id = ps.user_id WHERE f2.settled_at IS NOT NULL ORDER BY f2.settled_at DESC LIMIT 1) as last_fight_id
		   FROM fight_players fp JOIN fights f ON f.id = fp.fight_id
		   WHERE fp.user_id = ps.user_id AND f.settled_at IS NOT NULL
		 ) fs ON true`+currentStreakJoin+`
		 ORDER BY ps.mmr DESC, ps.user_id LIMIT $1`, limit)
	if err != nil {
		return nil, fmt.Errorf("store: leaderboard global: %w", err)
	}
	defer rows.Close()
	return scanLeaderboard(rows)
}

func (s *Store) leaderboardWeekly(ctx context.Context, limit int) ([]LeaderboardRow, error) {
	weekAgo := time.Now().AddDate(0, 0, -7)
	rows, err := s.pool.Query(ctx,
		`SELECT ROW_NUMBER() OVER (ORDER BY COALESCE(fs.weekly_wins,0) DESC, ps.mmr DESC)::int,
		 u.id, u.username::text, ps.mmr, ps.level,
		 COALESCE(fs.wins,0), COALESCE(fs.losses,0), COALESCE(fs.draws,0),
		 COALESCE(ws.streak,0), ps.combat_rating, fs.last_fight_id
		 FROM player_stats ps
		 JOIN users u ON u.id = ps.user_id
		 JOIN admissions a ON a.user_id = ps.user_id AND a.status = 'ACTIVE'
		 LEFT JOIN LATERAL (
		   SELECT count(*) FILTER (WHERE fp.result='WIN') as weekly_wins,
		          count(*) FILTER (WHERE fp.result='WIN') as wins,
		          count(*) FILTER (WHERE fp.result='LOSS') as losses,
		          count(*) FILTER (WHERE fp.result='DRAW') as draws,
		          (SELECT f2.id FROM fights f2 JOIN fight_players fp2 ON fp2.fight_id = f2.id AND fp2.user_id = ps.user_id WHERE f2.settled_at IS NOT NULL AND f2.settled_at >= $2 ORDER BY f2.settled_at DESC LIMIT 1) as last_fight_id
		   FROM fight_players fp JOIN fights f ON f.id = fp.fight_id
		   WHERE fp.user_id = ps.user_id AND f.settled_at IS NOT NULL AND f.settled_at >= $2
		 ) fs ON true`+currentStreakJoin+`
		 ORDER BY weekly_wins DESC, ps.mmr DESC, ps.user_id LIMIT $1`, limit, weekAgo)
	if err != nil {
		return nil, fmt.Errorf("store: leaderboard weekly: %w", err)
	}
	defer rows.Close()
	return scanLeaderboard(rows)
}

func (s *Store) leaderboardStreak(ctx context.Context, limit int) ([]LeaderboardRow, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT ROW_NUMBER() OVER (ORDER BY COALESCE(ws.streak,0) DESC, ps.mmr DESC, ps.user_id)::int,
		 u.id, u.username::text, ps.mmr, ps.level,
		 COALESCE(fs.wins,0), COALESCE(fs.losses,0), COALESCE(fs.draws,0),
		 COALESCE(ws.streak,0), ps.combat_rating, fs.last_fight_id
		 FROM player_stats ps
		 JOIN users u ON u.id = ps.user_id
		 JOIN admissions a ON a.user_id = ps.user_id AND a.status = 'ACTIVE'
		 LEFT JOIN LATERAL (
		   SELECT count(*) FILTER (WHERE fp.result='WIN') as wins,
		          count(*) FILTER (WHERE fp.result='LOSS') as losses,
		          count(*) FILTER (WHERE fp.result='DRAW') as draws,
		          (SELECT f2.id FROM fights f2 JOIN fight_players fp2 ON fp2.fight_id = f2.id AND fp2.user_id = ps.user_id WHERE f2.settled_at IS NOT NULL ORDER BY f2.settled_at DESC LIMIT 1) as last_fight_id
		   FROM fight_players fp JOIN fights f ON f.id = fp.fight_id
		   WHERE fp.user_id = ps.user_id AND f.settled_at IS NOT NULL
		 ) fs ON true`+currentStreakJoin+`
		 ORDER BY COALESCE(ws.streak,0) DESC, ps.mmr DESC, ps.user_id LIMIT $1`, limit)
	if err != nil {
		return nil, fmt.Errorf("store: leaderboard streak: %w", err)
	}
	defer rows.Close()
	return scanLeaderboard(rows)
}

func (s *Store) LeaderboardMe(ctx context.Context, period string, userID string) (LeaderboardRow, error) {
	rows, err := s.Leaderboard(ctx, period, 1000, userID)
	if err != nil {
		return LeaderboardRow{}, fmt.Errorf("store: leaderboard me: %w", err)
	}
	for _, row := range rows {
		if row.UserID == userID {
			return row, nil
		}
	}
	return LeaderboardRow{UserID: userID}, nil
}

func scanLeaderboard(rows pgx.Rows) ([]LeaderboardRow, error) {
	var out []LeaderboardRow
	for rows.Next() {
		var r LeaderboardRow
		if err := rows.Scan(&r.Rank, &r.UserID, &r.Username, &r.Rating, &r.Level,
			&r.Wins, &r.Losses, &r.Draws, &r.Streak, &r.CombatRating, &r.LastFightID); err != nil {
			return nil, fmt.Errorf("store: scan leaderboard: %w", err)
		}
		out = append(out, r)
	}
	return out, rows.Err()
}
