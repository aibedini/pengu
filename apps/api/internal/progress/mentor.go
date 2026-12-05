package progress

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"

	"pengu/internal/social"
)

// The mentor: Nonno Frost, an old consigliere, walks a new family through
// the city in ten missions. Each mission is checked on the server from the
// player's real state and pays fish and XP once. Missions are claimed in
// order. Rewards are never coins.

// MentorStep is one starter mission.
type MentorStep struct {
	Key        string `json:"key"`
	Title      string `json:"title"`
	Line       string `json:"line"` // what the mentor says
	Goal       string `json:"goal"` // what the player must do
	Href       string `json:"href"` // where in the app to do it
	RewardFish int64  `json:"rewardFish"`
	RewardXP   int    `json:"rewardXp"`
}

// MentorSteps in order.
var MentorSteps = []MentorStep{
	{"fish_market", "Open a front", "Every family needs an honest-looking business. Fish pays for everything.",
		"Build a fish market in your hideout.", "/hideout", 100, 10},
	{"headquarters_2", "A proper seat", "A bigger headquarters lets every other building grow.",
		"Raise your headquarters to level 2.", "/hideout", 150, 10},
	{"counting_room", "Keep the books", "Smart families win. Accountants make know-how, and know-how buys research.",
		"Build a counting room.", "/hideout", 150, 15},
	{"research", "First idea", "Spend your know-how. Every research makes the family stronger for good.",
		"Finish your first research.", "/research", 200, 15},
	{"streak", "Show up", "A boss who shows up every day gets paid every day.",
		"Claim your daily reward on the home screen.", "/", 100, 10},
	{"hire", "Hire a crew", "Buildings don't run themselves. Hire some penguins.",
		"Have a crew of 5 penguins in a hideout.", "/crew", 150, 15},
	{"assign", "Put them to work", "Idle penguins eat and do nothing. Give them jobs.",
		"Give 5 crew members a job.", "/crew", 150, 15},
	{"donate", "Pay respect", "The district is your team. Help its works and the whole district earns more.",
		"Give 100 fish to your district works.", "/city", 200, 20},
	{"trade", "Do business", "Your district makes one good. The others you buy or sell on the market.",
		"Buy or sell goods on the goods market.", "/trade", 250, 25},
	{"district_chat", "Meet the family", "Tonight your district fights as one. Say hello and plan the night.",
		"Write a message in your district chat.", "/messages", 500, 50},
}

// Mentor errors.
var (
	ErrMentorDone    = errors.New("progress: all missions are done")
	ErrMentorNotDone = errors.New("progress: the current mission is not done yet")
)

// MentorState is the mentor panel.
type MentorState struct {
	Step     int              `json:"step"` // missions claimed; == len(steps) when finished
	Finished bool             `json:"finished"`
	Current  *MentorStep      `json:"current"`
	Ready    bool             `json:"ready"` // the current mission is done and can be claimed
	Steps    []MentorStepView `json:"steps"`
}

// MentorStepView is a mission with its state.
type MentorStepView struct {
	MentorStep
	Done    bool `json:"done"`
	Claimed bool `json:"claimed"`
}

type queryRower interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func (s *Service) mentorDone(ctx context.Context, q queryRower, userID string) (map[string]bool, error) {
	var market, hq, counting, research, streak, crew, assigned, donated, trades, chat int
	err := q.QueryRow(ctx, `
		SELECT
		  (SELECT count(*) FROM hideout_buildings hb JOIN hideouts h ON h.id = hb.hideout_id WHERE h.user_id = $1 AND hb.building = 'fish_market'),
		  COALESCE((SELECT max(hb.level) FROM hideout_buildings hb JOIN hideouts h ON h.id = hb.hideout_id WHERE h.user_id = $1 AND hb.building = 'headquarters'), 0),
		  (SELECT count(*) FROM hideout_buildings hb JOIN hideouts h ON h.id = hb.hideout_id WHERE h.user_id = $1 AND hb.building = 'counting_room'),
		  (SELECT count(*) FROM hideout_research r JOIN hideouts h ON h.id = r.hideout_id WHERE h.user_id = $1),
		  (SELECT count(*) FROM player_streaks WHERE user_id = $1 AND last_day IS NOT NULL),
		  COALESCE((SELECT max(crew_total) FROM hideouts WHERE user_id = $1), 0),
		  COALESCE((SELECT max(crew_fishers + crew_runners + crew_accountants + crew_muscle + crew_lookouts) FROM hideouts WHERE user_id = $1), 0),
		  COALESCE((SELECT sum(fish_total) FROM district_donations WHERE user_id = $1), 0),
		  (SELECT count(*) FROM (SELECT 1 FROM trade_fills f JOIN trade_offers o ON o.id = f.offer_id
		    WHERE f.buyer_id = $1 OR o.seller_id = $1 LIMIT 1) t),
		  (SELECT count(*) FROM (SELECT 1 FROM messages WHERE sender_id = $1 AND district_id IS NOT NULL LIMIT 1) m)`, userID).
		Scan(&market, &hq, &counting, &research, &streak, &crew, &assigned, &donated, &trades, &chat)
	if err != nil {
		return nil, fmt.Errorf("progress: mentor state: %w", err)
	}
	return map[string]bool{
		"fish_market": market > 0, "headquarters_2": hq >= 2, "counting_room": counting > 0, "research": research > 0,
		"streak": streak > 0, "hire": crew >= 5, "assign": assigned >= 5, "donate": donated >= 100,
		"trade": trades > 0, "district_chat": chat > 0,
	}, nil
}

func (s *Service) mentorState(ctx context.Context, q queryRower, userID string, step int) (MentorState, error) {
	done, err := s.mentorDone(ctx, q, userID)
	if err != nil {
		return MentorState{}, err
	}
	st := MentorState{Step: step, Finished: step >= len(MentorSteps)}
	for i, m := range MentorSteps {
		st.Steps = append(st.Steps, MentorStepView{MentorStep: m, Done: done[m.Key] || i < step, Claimed: i < step})
	}
	if !st.Finished {
		cur := MentorSteps[step]
		st.Current = &cur
		st.Ready = done[cur.Key]
	}
	return st, nil
}

// Mentor returns the mentor panel.
func (s *Service) Mentor(ctx context.Context, userID string) (MentorState, error) {
	var step int
	err := s.pool.QueryRow(ctx, `SELECT COALESCE((SELECT step FROM mentor_progress WHERE user_id = $1), 0)`, userID).Scan(&step)
	if err != nil {
		return MentorState{}, err
	}
	return s.mentorState(ctx, s.pool, userID, step)
}

// ClaimMentor pays the current mission and moves to the next one.
func (s *Service) ClaimMentor(ctx context.Context, userID string) (MentorState, MentorStep, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return MentorState{}, MentorStep{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	if _, err := tx.Exec(ctx, `INSERT INTO mentor_progress (user_id) VALUES ($1) ON CONFLICT DO NOTHING`, userID); err != nil {
		return MentorState{}, MentorStep{}, err
	}
	var step int
	if err := tx.QueryRow(ctx, `SELECT step FROM mentor_progress WHERE user_id = $1 FOR UPDATE`, userID).Scan(&step); err != nil {
		return MentorState{}, MentorStep{}, err
	}
	st, err := s.mentorState(ctx, tx, userID, step)
	if err != nil {
		return MentorState{}, MentorStep{}, err
	}
	if st.Finished {
		return st, MentorStep{}, ErrMentorDone
	}
	if !st.Ready {
		return st, MentorStep{}, ErrMentorNotDone
	}
	m := *st.Current
	if _, err := tx.Exec(ctx, `UPDATE mentor_progress SET step = step + 1, updated_at = now() WHERE user_id = $1`, userID); err != nil {
		return MentorState{}, MentorStep{}, err
	}
	if err := s.reward(ctx, tx, userID, m.RewardXP, m.RewardFish); err != nil {
		return MentorState{}, MentorStep{}, err
	}
	if err := social.Notify(ctx, tx, userID, social.KindMentor, map[string]any{
		"key": m.Key, "title": m.Title, "fish": m.RewardFish, "xp": m.RewardXP}); err != nil {
		return MentorState{}, MentorStep{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return MentorState{}, MentorStep{}, err
	}
	st, err = s.Mentor(ctx, userID)
	return st, m, err
}
