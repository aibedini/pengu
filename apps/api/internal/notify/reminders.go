package notify

import (
	"context"
	"time"
)

// Reminders are notifications the worker makes by itself. They only go to
// players who linked a bot or turned on browser push, so the in-game feed
// of everyone else stays clean, and each kind goes out once per game day.

// StorageCheck reports the first good that is at its storage cap in the
// player's active hideout, or "".
type StorageCheck func(ctx context.Context, userID string) string

// reachable lists players with at least one outside channel.
func (s *Service) reachable(ctx context.Context, extra string, args ...any) ([]string, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT u.id::text FROM users u
		 WHERE (EXISTS (SELECT 1 FROM notify_links l WHERE l.user_id = u.id)
		     OR EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.user_id = u.id))
		   AND NOT EXISTS (SELECT 1 FROM notify_prefs np WHERE np.user_id = u.id AND np.muted)
		   `+extra, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	return ids, rows.Err()
}

// remind writes the notification once per kind per game day.
func (s *Service) remind(ctx context.Context, userID, kind string, day time.Time, payload map[string]any) bool {
	tag, err := s.pool.Exec(ctx, `INSERT INTO notify_reminders (user_id, kind, day) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
		userID, kind, day.Format("2006-01-02"))
	if err != nil || tag.RowsAffected() == 0 {
		return false
	}
	if payload == nil {
		payload = map[string]any{}
	}
	_, err = s.pool.Exec(ctx, `INSERT INTO notifications (user_id, kind, payload) VALUES ($1, $2, $3)`, userID, kind, payload)
	return err == nil
}

// Remind runs every reminder check once. lockAt is today's fight lock.
func (s *Service) Remind(ctx context.Context, now, lockAt time.Time, storage StorageCheck) int {
	local := now.In(s.loc)
	day := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, s.loc)
	sent := 0

	// Ten minutes before the lock, for anyone who fought in the last week.
	if d := lockAt.Sub(now); d > 0 && d <= 10*time.Minute {
		ids, _ := s.reachable(ctx, `AND EXISTS (SELECT 1 FROM fight_players fp JOIN fights f ON f.id = fp.fight_id
			WHERE fp.user_id = u.id AND f.night > (now() - interval '7 days')::date)`)
		for _, id := range ids {
			if s.remind(ctx, id, "lock_soon", day, nil) {
				sent++
			}
		}
	}

	// No other reminders in quiet hours.
	if s.inQuietHours(now) {
		return sent
	}

	// Crime energy full (10 energy, 1 per 30 minutes).
	ids, _ := s.reachable(ctx, `AND EXISTS (SELECT 1 FROM player_crime pc WHERE pc.user_id = u.id
		AND (pc.jail_until IS NULL OR pc.jail_until < now())
		AND pc.energy + floor(extract(epoch FROM now() - pc.energy_at) / 1800) >= 10
		AND pc.energy_at < now() - interval '30 minutes')`)
	for _, id := range ids {
		if s.remind(ctx, id, "energy_full", day, nil) {
			sent++
		}
	}

	// From 19:00, a streak of 3+ that was not claimed today is at risk.
	if local.Hour() >= 19 {
		ids, _ := s.reachable(ctx, `AND EXISTS (SELECT 1 FROM player_streaks ps WHERE ps.user_id = u.id
			AND ps.current >= 3 AND ps.last_day = $1::date - 1)`, day.Format("2006-01-02"))
		for _, id := range ids {
			if s.remind(ctx, id, "streak_risk", day, nil) {
				sent++
			}
		}
	}

	// From noon, a player seen in the last two weeks who has not opened
	// today's free chest gets one nudge.
	if local.Hour() >= 12 {
		ids, _ := s.reachable(ctx, `AND NOT EXISTS (SELECT 1 FROM player_chests c WHERE c.user_id = u.id AND c.day = $1::date)
			AND EXISTS (SELECT 1 FROM player_days d WHERE d.user_id = u.id AND d.day >= $1::date - 14)`, day.Format("2006-01-02"))
		for _, id := range ids {
			if s.remind(ctx, id, "chest_ready", day, nil) {
				sent++
			}
		}
	}

	if storage != nil && local.Minute()%15 == 0 {
		ids, _ := s.reachable(ctx, `AND NOT EXISTS (SELECT 1 FROM notify_reminders r WHERE r.user_id = u.id AND r.kind = 'storage_full' AND r.day = $1::date)`,
			day.Format("2006-01-02"))
		for _, id := range ids {
			if g := storage(ctx, id); g != "" && s.remind(ctx, id, "storage_full", day, map[string]any{"good": g}) {
				sent++
			}
		}
	}
	return sent
}

// ExpeditionsBack tells players whose penguin just came back. It runs every
// few seconds; each trip is told once.
func (s *Service) ExpeditionsBack(ctx context.Context) int {
	tag, err := s.pool.Exec(ctx, `
		WITH back AS (
		  UPDATE expeditions SET notified = true
		   WHERE NOT notified AND claimed_at IS NULL AND ends_at <= now()
		  RETURNING user_id, dest)
		INSERT INTO notifications (user_id, kind, payload)
		SELECT user_id, 'expedition_back', jsonb_build_object('dest', dest) FROM back`)
	if err != nil {
		return 0
	}
	return int(tag.RowsAffected())
}
