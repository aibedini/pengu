// Package progress is the gamification layer: mafia ranks from level,
// daily streaks, and achievements. Rewards are XP and hideout goods only;
// coins are real money and only move through the ledger.
package progress

import (
	"context"
	"errors"
	"fmt"
	"math"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"pengu/internal/hideout"
	"pengu/internal/social"
)

// LevelForXP mirrors the SQL in store.AddXP: 1 + floor(sqrt(xp / 40)).
func LevelForXP(xp int64) int {
	if xp <= 0 {
		return 1
	}
	return 1 + int(math.Floor(math.Sqrt(float64(xp)/40.0)))
}

// XPForLevel is the total XP needed to reach level.
func XPForLevel(level int) int64 {
	if level <= 1 {
		return 0
	}
	return int64(40 * (level - 1) * (level - 1))
}

// Rank is a mafia title earned by level.
type Rank struct {
	Key      string `json:"key"`
	Title    string `json:"title"`
	MinLevel int    `json:"minLevel"`
}

// Ranks from street to the top, in level order.
var Ranks = []Rank{
	{"associate", "Associate", 1},
	{"soldier", "Soldier", 3},
	{"capo", "Capo", 6},
	{"consigliere", "Consigliere", 10},
	{"underboss", "Underboss", 15},
	{"boss", "Boss", 20},
	{"godfather", "Godfather", 30},
}

// RankFor returns the rank for a level and the next one (nil at the top).
func RankFor(level int) (Rank, *Rank) {
	idx := 0
	for i, r := range Ranks {
		if level >= r.MinLevel {
			idx = i
		}
	}
	if idx+1 < len(Ranks) {
		next := Ranks[idx+1]
		return Ranks[idx], &next
	}
	return Ranks[idx], nil
}

// StreakReward is what claiming day n of a streak pays.
func StreakReward(day int) (fish int64, xp int) {
	if day < 1 {
		day = 1
	}
	step := day
	if step > 7 {
		step = 7
	}
	fish = 100 + 50*int64(step-1)
	xp = 10
	if day%7 == 0 {
		fish += 300
		xp += 40
	}
	return fish, xp
}

// Achievement is a catalog entry.
type Achievement struct {
	Key         string `json:"key"`
	Title       string `json:"title"`
	Description string `json:"description"`
	RewardXP    int    `json:"rewardXp"`
	RewardFish  int64  `json:"rewardFish"`
}

// Catalog of achievements, checked by Evaluate.
var Catalog = []Achievement{
	{"first_words", "First Words", "Send your first message.", 10, 50},
	{"first_brick", "Laying Bricks", "Start your first construction.", 10, 100},
	{"headquarters_5", "Solid Front", "Raise your headquarters to level 5.", 60, 500},
	{"made_man", "Made Penguin", "Reach level 3 and become a Soldier.", 30, 300},
	{"capo", "Capo", "Reach level 6.", 80, 800},
	{"first_blood", "First Blood", "Win your first night fight.", 20, 200},
	{"enforcer", "Enforcer", "Win 10 night fights.", 100, 1000},
	{"turf_king", "Turf King", "Fight for the district that controls the city.", 50, 500},
	{"turf_dynasty", "Dynasty", "Win 5 turf wars with your district.", 150, 1500},
	{"loyal_7", "Loyal", "Keep a 7-day streak.", 50, 500},
	{"new_turf", "New Turf", "Move your family to another district.", 10, 100},
	{"bright_idea", "Bright Idea", "Finish your first research.", 15, 150},
	{"mastermind", "Mastermind", "Finish 8 researches.", 120, 1200},
	{"patron", "Patron", "Give 1,000 fish to your district works.", 40, 300},
	{"first_deal", "First Deal", "Buy or sell goods on the market.", 15, 100},
	{"full_house", "Full House", "Have a crew of 20 penguins in one hideout.", 25, 200},
	{"first_heist", "First Heist", "Win your first raid.", 30, 200},
	{"eyes_everywhere", "Eyes Everywhere", "Bring back your first scouting report.", 15, 100},
	{"street_regular", "Street Regular", "Fight 50 street fights.", 40, 300},
	{"veteran", "Veteran", "Fight 50 night fights.", 120, 1000},
	{"front_liner", "Front Liner", "Stand on your district's front line 5 times.", 60, 500},
	{"revenge_served", "Revenge Served", "Win a revenge rematch.", 30, 250},
	{"city_league", "Big Shot", "Reach the City league in a season.", 100, 800},
	{"decorated", "Decorated", "Collect a season reward.", 30, 200},
	{"mission_10", "Busy Bee", "Collect 10 mission rewards.", 40, 300},
}

// Errors.
var ErrAlreadyClaimed = errors.New("progress: streak already claimed today")

// Service evaluates and pays progression.
type Service struct {
	pool    *pgxpool.Pool
	hideout *hideout.Service
	loc     *time.Location
	now     func() time.Time
}

// New builds a Service; loc is the game timezone for streak days.
func New(pool *pgxpool.Pool, hs *hideout.Service, loc *time.Location) *Service {
	if loc == nil {
		loc = time.UTC
	}
	return &Service{pool: pool, hideout: hs, loc: loc, now: time.Now}
}

// WithClock returns a copy using now (tests).
func (s *Service) WithClock(now func() time.Time) *Service {
	c := *s
	c.now = now
	return &c
}

// Streak is the player's streak state.
type Streak struct {
	Current      int     `json:"current"`
	Best         int     `json:"best"`
	ClaimedToday bool    `json:"claimedToday"`
	NextDay      int     `json:"nextDay"`
	NextFish     int64   `json:"nextFish"`
	NextXP       int     `json:"nextXp"`
	LastDay      *string `json:"lastDay"`
	// Broken is true when the streak was missed and starts again at day 1.
	Broken bool `json:"broken"`
	// Freezes save the streak on a missed day (max MaxFreezes); one more
	// is earned at the end of every 7-day block.
	Freezes    int `json:"freezes"`
	MaxFreezes int `json:"maxFreezes"`
	// FreezeNeeded is how many freezes the next claim will use for missed days.
	FreezeNeeded int `json:"freezeNeeded"`
	// Week is the server's reward schedule for the 7-day block that holds
	// today's day (days 1-7, 8-14, ...), so the UI never guesses rewards.
	Week []StreakDay `json:"week"`
}

// StreakDay is one day of the streak schedule.
type StreakDay struct {
	Day  int   `json:"day"`
	Fish int64 `json:"fish"`
	XP   int   `json:"xp"`
}

// StreakWeek returns the schedule for the 7-day block holding day.
func StreakWeek(day int) []StreakDay {
	if day < 1 {
		day = 1
	}
	first := (day-1)/7*7 + 1
	out := make([]StreakDay, 0, 7)
	for d := first; d < first+7; d++ {
		f, x := StreakReward(d)
		out = append(out, StreakDay{Day: d, Fish: f, XP: x})
	}
	return out
}

func (s *Service) today() time.Time {
	l := s.now().In(s.loc)
	return time.Date(l.Year(), l.Month(), l.Day(), 0, 0, 0, 0, time.UTC)
}

func (s *Service) streak(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, userID string) (Streak, error) {
	st := Streak{Freezes: 1, MaxFreezes: MaxFreezes}
	var last *time.Time
	err := q.QueryRow(ctx, `SELECT current, best, last_day, freezes FROM player_streaks WHERE user_id = $1`, userID).
		Scan(&st.Current, &st.Best, &last, &st.Freezes)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return st, err
	}
	today := s.today()
	// Missed days: the days between the last claim and today, except days
	// on vacation. Freezes cover them when there are enough.
	if last != nil && last.Before(today.AddDate(0, 0, -1)) && st.Current > 0 {
		missed := int(today.Sub(*last).Hours()/24) - 1
		missed -= s.vacationDays(ctx, q, userID, last.AddDate(0, 0, 1), today.AddDate(0, 0, -1))
		if missed <= st.Freezes {
			st.FreezeNeeded = max(missed, 0)
			y := today.AddDate(0, 0, -1)
			last = &y // treated as claimed yesterday
		}
	}
	switch {
	case last == nil:
		st.NextDay = 1
	case last.Equal(today):
		st.ClaimedToday = true
		st.NextDay = st.Current + 1
	case last.Equal(today.AddDate(0, 0, -1)):
		st.NextDay = st.Current + 1
	default:
		st.Current = 0 // broken: shows as reset until claimed
		st.NextDay = 1
		st.Broken = true
	}
	if last != nil {
		d := last.Format("2006-01-02")
		st.LastDay = &d
	}
	st.NextFish, st.NextXP = StreakReward(st.NextDay)
	// After claiming, keep showing the block that holds today's claim.
	if st.ClaimedToday {
		st.Week = StreakWeek(st.Current)
	} else {
		st.Week = StreakWeek(st.NextDay)
	}
	return st, nil
}

// ClaimStreak claims today's streak reward.
func (s *Service) ClaimStreak(ctx context.Context, userID string) (Streak, int64, int, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Streak{}, 0, 0, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	if _, err := tx.Exec(ctx, `INSERT INTO player_streaks (user_id) VALUES ($1) ON CONFLICT DO NOTHING`, userID); err != nil {
		return Streak{}, 0, 0, err
	}
	if _, err := tx.Exec(ctx, `SELECT 1 FROM player_streaks WHERE user_id = $1 FOR UPDATE`, userID); err != nil {
		return Streak{}, 0, 0, err
	}
	st, err := s.streak(ctx, tx, userID)
	if err != nil {
		return Streak{}, 0, 0, err
	}
	if st.ClaimedToday {
		return st, 0, 0, ErrAlreadyClaimed
	}
	day := st.NextDay
	fish, xp := StreakReward(day)
	freezes := st.Freezes - st.FreezeNeeded
	if day%7 == 0 {
		freezes = min(freezes+1, MaxFreezes)
	}
	if _, err := tx.Exec(ctx,
		`UPDATE player_streaks SET current = $2, best = GREATEST(best, $2), last_day = $3, freezes = $4 WHERE user_id = $1`,
		userID, day, s.today(), freezes); err != nil {
		return Streak{}, 0, 0, err
	}
	if err := s.reward(ctx, tx, userID, xp, fish); err != nil {
		return Streak{}, 0, 0, err
	}
	if err := social.Notify(ctx, tx, userID, social.KindStreak, map[string]any{"day": day, "fish": fish, "xp": xp}); err != nil {
		return Streak{}, 0, 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Streak{}, 0, 0, err
	}
	st, err = s.streak(ctx, s.pool, userID)
	return st, fish, xp, err
}

func (s *Service) reward(ctx context.Context, tx pgx.Tx, userID string, xp int, fish int64) error {
	if xp > 0 {
		if _, err := tx.Exec(ctx, `
			UPDATE player_stats SET xp = xp + $2,
			       level = GREATEST(level, 1 + floor(sqrt((xp + $2) / 40.0))::int), updated_at = now()
			 WHERE user_id = $1`, userID, xp); err != nil {
			return fmt.Errorf("progress: xp: %w", err)
		}
	}
	if fish > 0 {
		return s.hideout.AddGoods(ctx, tx, userID, map[string]int64{hideout.Fish: fish})
	}
	return nil
}

type counters struct {
	messages, builds, hqLevel, level, wins, turfWins, bestStreak, research, donated, trades int
	crew, heists, scouts                                                                    int
	street, nights, frontLines, revenges, bestPoints, seasonRewards, missions               int
	moved                                                                                   bool
}

func (s *Service) counters(ctx context.Context, userID string) (counters, error) {
	var c counters
	err := s.pool.QueryRow(ctx, `
		SELECT
		  (SELECT count(*) FROM (SELECT 1 FROM messages WHERE sender_id = $1 LIMIT 1) m),
		  (SELECT count(*) FROM (SELECT 1 FROM build_queue bq JOIN hideouts h ON h.id = bq.hideout_id WHERE h.user_id = $1 LIMIT 1) b),
		  COALESCE((SELECT max(hb.level) FROM hideout_buildings hb JOIN hideouts h ON h.id = hb.hideout_id
		             WHERE h.user_id = $1 AND hb.building = 'headquarters'), 0),
		  COALESCE((SELECT level FROM player_stats WHERE user_id = $1), 1),
		  (SELECT count(*) FROM fight_players WHERE user_id = $1 AND result = 'WIN'),
		  (SELECT count(*) FROM turf_members WHERE user_id = $1 AND outcome = 'WON'),
		  COALESCE((SELECT best FROM player_streaks WHERE user_id = $1), 0),
		  COALESCE((SELECT district_changed_at IS NOT NULL FROM hideouts WHERE user_id = $1 AND is_home), false),
		  (SELECT count(*) FROM hideout_research r JOIN hideouts h ON h.id = r.hideout_id WHERE h.user_id = $1),
		  COALESCE((SELECT sum(fish_total) FROM district_donations WHERE user_id = $1), 0),
		  (SELECT count(*) FROM (SELECT 1 FROM trade_fills f JOIN trade_offers o ON o.id = f.offer_id
		    WHERE f.buyer_id = $1 OR o.seller_id = $1 LIMIT 1) t),
		  COALESCE((SELECT max(crew_total) FROM hideouts WHERE user_id = $1), 0),
		  (SELECT count(*) FROM (SELECT 1 FROM raids WHERE attacker_id = $1 AND won LIMIT 1) r),
		  (SELECT count(*) FROM (SELECT 1 FROM scout_reports WHERE user_id = $1 AND success LIMIT 1) s),
		  (SELECT count(*) FROM street_fights WHERE user_id = $1),
		  (SELECT count(*) FROM fight_players WHERE user_id = $1 AND result IS NOT NULL),
		  (SELECT count(*) FROM turf_members WHERE user_id = $1 AND front_line),
		  (SELECT count(*) FROM rivalries r
		     JOIN fights f ON f.night = r.night
		     JOIN fight_players me ON me.fight_id = f.id AND me.user_id = $1 AND me.result = 'WIN'
		     JOIN fight_players op ON op.fight_id = f.id
		          AND op.user_id = CASE WHEN r.challenger_id = $1 THEN r.target_id ELSE r.challenger_id END
		    WHERE r.status = 'USED' AND (r.challenger_id = $1 OR r.target_id = $1)),
		  COALESCE((SELECT max(points) FROM season_standings WHERE user_id = $1), 0),
		  (SELECT count(*) FROM season_rewards WHERE user_id = $1 AND claimed_at IS NOT NULL),
		  (SELECT count(*) FROM mission_claims WHERE user_id = $1)`, userID).
		Scan(&c.messages, &c.builds, &c.hqLevel, &c.level, &c.wins, &c.turfWins, &c.bestStreak, &c.moved, &c.research,
			&c.donated, &c.trades, &c.crew, &c.heists, &c.scouts,
			&c.street, &c.nights, &c.frontLines, &c.revenges, &c.bestPoints, &c.seasonRewards, &c.missions)
	return c, err
}

func earned(c counters) map[string]bool {
	return map[string]bool{
		"first_words":     c.messages > 0,
		"first_brick":     c.builds > 0,
		"headquarters_5":  c.hqLevel >= 5,
		"made_man":        c.level >= 3,
		"capo":            c.level >= 6,
		"first_blood":     c.wins >= 1,
		"enforcer":        c.wins >= 10,
		"turf_king":       c.turfWins >= 1,
		"turf_dynasty":    c.turfWins >= 5,
		"loyal_7":         c.bestStreak >= 7,
		"new_turf":        c.moved,
		"bright_idea":     c.research >= 1,
		"mastermind":      c.research >= 8,
		"patron":          c.donated >= 1000,
		"first_deal":      c.trades > 0,
		"full_house":      c.crew >= 20,
		"first_heist":     c.heists > 0,
		"eyes_everywhere": c.scouts > 0,
		"street_regular":  c.street >= 50,
		"veteran":         c.nights >= 50,
		"front_liner":     c.frontLines >= 5,
		"revenge_served":  c.revenges >= 1,
		"city_league":     c.bestPoints >= 900,
		"decorated":       c.seasonRewards >= 1,
		"mission_10":      c.missions >= 10,
	}
}

// progressOf is how far a player is towards each achievement: {have, need}.
// It mirrors earned.
func progressOf(c counters) map[string][2]int {
	b := func(ok bool) int {
		if ok {
			return 1
		}
		return 0
	}
	return map[string][2]int{
		"first_words":     {min(c.messages, 1), 1},
		"first_brick":     {min(c.builds, 1), 1},
		"headquarters_5":  {c.hqLevel, 5},
		"made_man":        {c.level, 3},
		"capo":            {c.level, 6},
		"first_blood":     {c.wins, 1},
		"enforcer":        {c.wins, 10},
		"turf_king":       {c.turfWins, 1},
		"turf_dynasty":    {c.turfWins, 5},
		"loyal_7":         {c.bestStreak, 7},
		"new_turf":        {b(c.moved), 1},
		"bright_idea":     {c.research, 1},
		"mastermind":      {c.research, 8},
		"patron":          {c.donated, 1000},
		"first_deal":      {min(c.trades, 1), 1},
		"full_house":      {c.crew, 20},
		"first_heist":     {min(c.heists, 1), 1},
		"eyes_everywhere": {min(c.scouts, 1), 1},
		"street_regular":  {c.street, 50},
		"veteran":         {c.nights, 50},
		"front_liner":     {c.frontLines, 5},
		"revenge_served":  {c.revenges, 1},
		"city_league":     {c.bestPoints, 900},
		"decorated":       {c.seasonRewards, 1},
		"mission_10":      {c.missions, 10},
	}
}

// Evaluate unlocks every newly earned achievement, pays its reward and
// notifies the player. Returns the keys unlocked now. Safe to call often:
// an unlock is exactly-once via the primary key.
func (s *Service) Evaluate(ctx context.Context, userID string) ([]string, error) {
	c, err := s.counters(ctx, userID)
	if err != nil {
		return nil, fmt.Errorf("progress: counters: %w", err)
	}
	got := earned(c)
	var unlocked []string
	for _, a := range Catalog {
		if !got[a.Key] {
			continue
		}
		ok, err := s.unlock(ctx, userID, a)
		if err != nil {
			return unlocked, err
		}
		if ok {
			unlocked = append(unlocked, a.Key)
		}
	}
	return unlocked, nil
}

func (s *Service) unlock(ctx context.Context, userID string, a Achievement) (bool, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	tag, err := tx.Exec(ctx,
		`INSERT INTO player_achievements (user_id, key) VALUES ($1, $2) ON CONFLICT DO NOTHING`, userID, a.Key)
	if err != nil {
		return false, err
	}
	if tag.RowsAffected() == 0 {
		return false, nil
	}
	if err := s.reward(ctx, tx, userID, a.RewardXP, a.RewardFish); err != nil {
		return false, err
	}
	if err := social.Notify(ctx, tx, userID, social.KindAchievement, map[string]any{
		"key": a.Key, "title": a.Title, "xp": a.RewardXP, "fish": a.RewardFish}); err != nil {
		return false, err
	}
	return true, tx.Commit(ctx)
}

// AchievementState is a catalog entry with the player's unlock time.
type AchievementState struct {
	Achievement
	UnlockedAt *time.Time `json:"unlockedAt"`
	// Have and Need drive the progress bar (Have is capped at Need).
	Have int `json:"have"`
	Need int `json:"need"`
}

// Profile is the player's progression summary.
type Profile struct {
	Level        int                `json:"level"`
	XP           int64              `json:"xp"`
	LevelXP      int64              `json:"levelXp"`
	NextLevelXP  int64              `json:"nextLevelXp"`
	Rank         Rank               `json:"rank"`
	NextRank     *Rank              `json:"nextRank"`
	Streak       Streak             `json:"streak"`
	Achievements []AchievementState `json:"achievements"`
}

// Profile evaluates achievements and returns the player's progression.
func (s *Service) Profile(ctx context.Context, userID string) (Profile, error) {
	if _, err := s.Evaluate(ctx, userID); err != nil {
		return Profile{}, err
	}
	var p Profile
	err := s.pool.QueryRow(ctx, `SELECT level, xp FROM player_stats WHERE user_id = $1`, userID).Scan(&p.Level, &p.XP)
	if errors.Is(err, pgx.ErrNoRows) {
		p.Level = 1
	} else if err != nil {
		return Profile{}, err
	}
	p.LevelXP, p.NextLevelXP = XPForLevel(p.Level), XPForLevel(p.Level+1)
	p.Rank, p.NextRank = RankFor(p.Level)
	if p.Streak, err = s.streak(ctx, s.pool, userID); err != nil {
		return Profile{}, err
	}
	rows, err := s.pool.Query(ctx, `SELECT key, unlocked_at FROM player_achievements WHERE user_id = $1`, userID)
	if err != nil {
		return Profile{}, err
	}
	defer rows.Close()
	at := map[string]time.Time{}
	for rows.Next() {
		var k string
		var t time.Time
		if err := rows.Scan(&k, &t); err != nil {
			return Profile{}, err
		}
		at[k] = t
	}
	if err := rows.Err(); err != nil {
		return Profile{}, err
	}
	c, err := s.counters(ctx, userID)
	if err != nil {
		return Profile{}, err
	}
	prog := progressOf(c)
	for _, a := range Catalog {
		st := AchievementState{Achievement: a}
		pr := prog[a.Key]
		st.Have, st.Need = min(pr[0], pr[1]), pr[1]
		if t, ok := at[a.Key]; ok {
			t := t
			st.UnlockedAt = &t
		}
		p.Achievements = append(p.Achievements, st)
	}
	return p, nil
}

// MaxFreezes is how many streak freezes a player can hold.
const MaxFreezes = 2

// vacationDays counts the days in [from, to] the player was on vacation.
func (s *Service) vacationDays(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, userID string, from, to time.Time) int {
	var n int
	_ = q.QueryRow(ctx, `
		SELECT COALESCE(greatest(0, (least($3::date, (COALESCE(ended_at, ends_at) AT TIME ZONE $4)::date)
		                          - greatest($2::date, (starts_at AT TIME ZONE $4)::date)) + 1), 0)
		  FROM player_vacations WHERE user_id = $1`, userID, from, to, s.loc.String()).Scan(&n)
	return n
}
