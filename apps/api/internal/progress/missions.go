package progress

import (
	"context"
	"errors"
	"fmt"
	"time"
)

// Mission periods.
const (
	Daily  = "DAILY"
	Weekly = "WEEKLY"
)

// Mission is a fight goal the server counts by itself (the client never
// reports progress). Rewards are fish and XP only, never coins.
type Mission struct {
	Key    string `json:"key"`
	Period string `json:"period"`
	Target int    `json:"target"`
	Fish   int64  `json:"fish"`
	XP     int    `json:"xp"`
}

// Missions is the fight mission catalog. Titles live in the web client
// (apps/web/src/lib/fa.ts, missionText) by key.
var Missions = []Mission{
	{"street_3", Daily, 3, 40, 8},       // 3 street fights today
	{"sandbox_1", Daily, 1, 20, 4},      // test your build once today
	{"street_win_2", Daily, 2, 40, 8},   // win 2 street fights today
	{"night_3", Weekly, 3, 150, 30},     // 3 night fights this week
	{"night_win_2", Weekly, 2, 200, 40}, // win 2 night fights this week
	{"street_15", Weekly, 15, 150, 30},  // 15 street fights this week
	{"turf_win", Weekly, 1, 200, 40},    // be in the district that wins a turf war
	{"front_line", Weekly, 1, 150, 30},  // stand on your district's front line
	{"revenge_win", Weekly, 1, 150, 30}, // win a revenge rematch
}

// WeeklyChest is the bonus for claiming any four weekly missions.
var WeeklyChest = Mission{Key: "weekly_chest", Period: Weekly, Target: 4, Fish: 400, XP: 80}

// Mission errors.
var (
	ErrUnknownMission  = errors.New("progress: unknown mission")
	ErrMissionNotReady = errors.New("progress: mission not finished yet")
	ErrMissionClaimed  = errors.New("progress: mission already claimed")
)

// MissionState is a mission with the player's progress this period.
type MissionState struct {
	Mission
	Progress  int       `json:"progress"`
	Claimed   bool      `json:"claimed"`
	Ready     bool      `json:"ready"` // finished and not claimed
	ResetsAt  time.Time `json:"resetsAt"`
	PeriodKey string    `json:"-"`
}

// MissionBoard is everything the missions screen shows.
type MissionBoard struct {
	Daily  []MissionState `json:"daily"`
	Weekly []MissionState `json:"weekly"`
	Chest  MissionState   `json:"chest"`
}

// periodBounds returns the first day of the period (a game date) and when
// it resets, for "today" in game time.
func (s *Service) periodBounds(period string) (start time.Time, resets time.Time) {
	today := s.today() // game date at 00:00 UTC
	if period == Daily {
		start = today
		return start, s.reset(start.AddDate(0, 0, 1))
	}
	wd := (int(today.Weekday()) + 6) % 7 // Monday = 0
	start = today.AddDate(0, 0, -wd)
	return start, s.reset(start.AddDate(0, 0, 7))
}

// reset turns a game date into the real instant midnight in game time.
func (s *Service) reset(day time.Time) time.Time {
	return time.Date(day.Year(), day.Month(), day.Day(), 0, 0, 0, 0, s.loc).UTC()
}

type missionCounts map[string]int

func (s *Service) missionCounts(ctx context.Context, userID string, from, to time.Time) (missionCounts, error) {
	var nights, nightWins, street, streetWins, sandbox, turfWins, front, revenge int
	err := s.pool.QueryRow(ctx, `
		SELECT
		  (SELECT count(*) FROM fight_players fp JOIN fights f ON f.id = fp.fight_id
		    WHERE fp.user_id = $1 AND fp.result IS NOT NULL AND f.night >= $2 AND f.night < $3),
		  (SELECT count(*) FROM fight_players fp JOIN fights f ON f.id = fp.fight_id
		    WHERE fp.user_id = $1 AND fp.result = 'WIN' AND f.night >= $2 AND f.night < $3),
		  (SELECT count(*) FROM street_fights WHERE user_id = $1 AND day >= $2 AND day < $3),
		  (SELECT count(*) FROM street_fights WHERE user_id = $1 AND result = 'WIN' AND day >= $2 AND day < $3),
		  COALESCE((SELECT sum(sandbox) FROM battle_daily_usage WHERE user_id = $1 AND day >= $2 AND day < $3), 0),
		  (SELECT count(*) FROM turf_members WHERE user_id = $1 AND outcome = 'WON' AND night >= $2 AND night < $3),
		  (SELECT count(*) FROM turf_members WHERE user_id = $1 AND front_line AND night >= $2 AND night < $3),
		  (SELECT count(*) FROM rivalries r
		     JOIN fights f ON f.night = r.night
		     JOIN fight_players me ON me.fight_id = f.id AND me.user_id = $1 AND me.result = 'WIN'
		     JOIN fight_players op ON op.fight_id = f.id
		          AND op.user_id = CASE WHEN r.challenger_id = $1 THEN r.target_id ELSE r.challenger_id END
		    WHERE r.status = 'USED' AND (r.challenger_id = $1 OR r.target_id = $1) AND r.night >= $2 AND r.night < $3)`,
		userID, from, to).Scan(&nights, &nightWins, &street, &streetWins, &sandbox, &turfWins, &front, &revenge)
	if err != nil {
		return nil, fmt.Errorf("progress: mission counts: %w", err)
	}
	return missionCounts{
		"night_3": nights, "night_win_2": nightWins, "street_3": street, "street_15": street,
		"street_win_2": streetWins, "sandbox_1": sandbox, "turf_win": turfWins, "front_line": front,
		"revenge_win": revenge,
	}, nil
}

func (s *Service) claimedKeys(ctx context.Context, userID string, keys []string) (map[string]bool, error) {
	rows, err := s.pool.Query(ctx, `SELECT key || '@' || period_start::text FROM mission_claims WHERE user_id = $1 AND key || '@' || period_start::text = ANY($2)`, userID, keys)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var k string
		if err := rows.Scan(&k); err != nil {
			return nil, err
		}
		out[k] = true
	}
	return out, rows.Err()
}

// MissionBoard returns today's and this week's missions with progress.
func (s *Service) MissionBoard(ctx context.Context, userID string) (MissionBoard, error) {
	var b MissionBoard
	dStart, dReset := s.periodBounds(Daily)
	wStart, wReset := s.periodBounds(Weekly)
	daily, err := s.missionCounts(ctx, userID, dStart, dStart.AddDate(0, 0, 1))
	if err != nil {
		return b, err
	}
	weekly, err := s.missionCounts(ctx, userID, wStart, wStart.AddDate(0, 0, 7))
	if err != nil {
		return b, err
	}
	var keys []string
	periodKey := func(m Mission) string {
		if m.Period == Daily {
			return m.Key + "@" + dStart.Format("2006-01-02")
		}
		return m.Key + "@" + wStart.Format("2006-01-02")
	}
	for _, m := range append(Missions, WeeklyChest) {
		keys = append(keys, periodKey(m))
	}
	claimed, err := s.claimedKeys(ctx, userID, keys)
	if err != nil {
		return b, err
	}
	weeklyClaimed := 0
	for _, m := range Missions {
		st := MissionState{Mission: m, Claimed: claimed[periodKey(m)], PeriodKey: periodKey(m)}
		if m.Period == Daily {
			st.Progress, st.ResetsAt = min(daily[m.Key], m.Target), dReset
			b.Daily = append(b.Daily, st)
		} else {
			st.Progress, st.ResetsAt = min(weekly[m.Key], m.Target), wReset
			if st.Claimed {
				weeklyClaimed++
			}
			b.Weekly = append(b.Weekly, st)
		}
	}
	for _, list := range [][]MissionState{b.Daily, b.Weekly} {
		for i := range list {
			list[i].Ready = list[i].Progress >= list[i].Target && !list[i].Claimed
		}
	}
	b.Chest = MissionState{Mission: WeeklyChest, Progress: weeklyClaimed, Claimed: claimed[periodKey(WeeklyChest)],
		ResetsAt: wReset, PeriodKey: periodKey(WeeklyChest)}
	b.Chest.Ready = b.Chest.Progress >= b.Chest.Target && !b.Chest.Claimed
	return b, nil
}

// ClaimMission pays a finished mission (or the weekly chest) once per
// period.
func (s *Service) ClaimMission(ctx context.Context, userID, key string) (MissionState, error) {
	b, err := s.MissionBoard(ctx, userID)
	if err != nil {
		return MissionState{}, err
	}
	var st *MissionState
	for _, list := range [][]MissionState{b.Daily, b.Weekly, {b.Chest}} {
		for i := range list {
			if list[i].Key == key {
				st = &list[i]
			}
		}
	}
	switch {
	case st == nil:
		return MissionState{}, ErrUnknownMission
	case st.Claimed:
		return *st, ErrMissionClaimed
	case !st.Ready:
		return *st, ErrMissionNotReady
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return MissionState{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	start := st.PeriodKey[len(st.Key)+1:]
	tag, err := tx.Exec(ctx, `INSERT INTO mission_claims (user_id, key, period_start) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
		userID, st.Key, start)
	if err != nil {
		return MissionState{}, fmt.Errorf("progress: claim mission: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return *st, ErrMissionClaimed
	}
	if err := s.reward(ctx, tx, userID, st.XP, st.Fish); err != nil {
		return MissionState{}, err
	}
	st.Claimed, st.Ready = true, false
	return *st, tx.Commit(ctx)
}
