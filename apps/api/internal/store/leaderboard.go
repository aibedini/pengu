package store

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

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
		 ) fs ON true
		 LEFT JOIN LATERAL (SELECT streak_calc(ps.user_id) as streak) ws ON true
		 ORDER BY ps.mmr DESC, ps.user_id LIMIT $1`, limit)
	if err != nil {
		return nil, fmt.Errorf("store: leaderboard global: %w", err)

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
		 ) fs ON true
		 LEFT JOIN LATERAL (SELECT streak_calc(ps.user_id) as streak) ws ON true
		 ORDER BY weekly_wins DESC, ps.mmr DESC LIMIT $1`, limit, weekAgo)
	if err != nil { return nil, fmt.Errorf("store: leaderboard weekly: %w", err) }
	defer rows.Close()
	return scanLeaderboard(rows)
}

func (s *Store) leaderboardStreak(ctx context.Context, limit int) ([]LeaderboardRow, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT ROW_NUMBER() OVER (ORDER BY COALESCE(ws.streak,0) DESC, ps.mmr DESC)::int,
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
		 ) fs ON true
		 LEFT JOIN LATERAL (SELECT streak_calc(ps.user_id) as streak) ws ON true
		 ORDER BY COALESCE(ws.streak,0) DESC, ps.mmr DESC LIMIT $1`, limit)
	if err != nil { return nil, fmt.Errorf("store: leaderboard streak: %w", err) }
	defer rows.Close()
	return scanLeaderboard(rows)
}

func (s *Store) LeaderboardMe(ctx context.Context, period string, userID string) (LeaderboardRow, error) {
	var row LeaderboardRow
	err := s.pool.QueryRow(ctx,
		`SELECT r.rank, r.user_id, r.username, r.rating, r.level, r.wins, r.losses, r.draws, r.streak, r.combat_rating, r.last_fight_id
		 FROM (SELECT ROW_NUMBER() OVER (ORDER BY ps.mmr DESC, ps.user_id)::int as rank,
		   u.id as user_id, u.username::text, ps.mmr as rating, ps.level,
		   COALESCE((SELECT count(*) FROM fight_players fp JOIN fights f ON f.id = fp.fight_id WHERE fp.user_id = ps.user_id AND f.settled_at IS NOT NULL AND fp.result='WIN'),0) as wins,
		   COALESCE((SELECT count(*) FROM fight_players fp JOIN fights f ON f.id = fp.fight_id WHERE fp.user_id = ps.user_id AND f.settled_at IS NOT NULL AND fp.result='LOSS'),0) as losses,
		   COALESCE((SELECT count(*) FROM fight_players fp JOIN fights f ON f.id = fp.fight_id WHERE fp.user_id = ps.user_id AND f.settled_at IS NOT NULL AND fp.result='DRAW'),0) as draws,
		   COALESCE(streak_calc(ps.user_id),0) as streak, ps.combat_rating,
		   (SELECT f2.id FROM fights f2 JOIN fight_players fp2 ON fp2.fight_id = f2.id AND fp2.user_id = ps.user_id WHERE f2.settled_at IS NOT NULL ORDER BY f2.settled_at DESC LIMIT 1) as last_fight_id
		   FROM player_stats ps JOIN users u ON u.id = ps.user_id
		   JOIN admissions a ON a.user_id = ps.user_id AND a.status = 'ACTIVE') r WHERE r.user_id = $1`, userID,
	).Scan(&row.Rank, &row.UserID, &row.Username, &row.Rating, &row.Level,
		&row.Wins, &row.Losses, &row.Draws, &row.Streak, &row.CombatRating, &row.LastFightID)
	if err != nil {
		if err == pgx.ErrNoRows {
			row.UserID = userID
			return row, nil
		}
		return row, fmt.Errorf("store: leaderboard me: %w", err)
	}
	return row, nil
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

	}
	defer rows.Close()
	return scanLeaderboard(rows)
}
