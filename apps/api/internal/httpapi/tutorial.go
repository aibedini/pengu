package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5"

	"pengu/internal/fight"
	"pengu/internal/hideout"
)

// The tutorial: a brand-new player's first fight, against the mentor (Nonno
// Frost), before any night. Nothing is at stake. Nonno tells the player his
// plan up front, so the lesson is the card triangle: pick the card that beats
// his card in each phase. A plan that wins at least two phases is shown a
// winning fight; otherwise a losing one with a hint, and the player tries
// again. The first win pays a small gift (fish and XP, never coins).

const (
	tutorialFish = 100
	tutorialXP   = 10
)

// nonnoPlan is told to the player before the fight.
var nonnoPlan = [3]fight.Card{fight.CardGuard, fight.CardGuard, fight.CardRush}

func nonnoBuild() fight.Build {
	b := fight.DefaultBuild("mentor-nonno")
	b.Plan = nonnoPlan
	return b
}

// beats reports whether card a beats card b (RUSH > FEINT > GUARD > RUSH).
func beats(a, b fight.Card) bool {
	return (a == fight.CardRush && b == fight.CardFeint) ||
		(a == fight.CardFeint && b == fight.CardGuard) ||
		(a == fight.CardGuard && b == fight.CardRush)
}

// tutorialOutcome picks, among fixed seeds, a fight whose result matches
// the lesson: a win when the plan wins two phases or more, else a loss.
func tutorialOutcome(plan [3]fight.Card) (fight.Outcome, int) {
	won := 0
	for i := range plan {
		if beats(plan[i], nonnoPlan[i]) {
			won++
		}
	}
	me := fight.DefaultBuild("tutorial-player")
	me.Plan = plan
	want := fight.Loss
	if won >= 2 {
		want = fight.Win
	}
	var first fight.Outcome
	for seed := int64(1); seed <= 200; seed++ {
		o := fight.Simulate(seed, me, nonnoBuild())
		if seed == 1 {
			first = o
		}
		if o.Result == want {
			return o, won
		}
	}
	return first, won
}

type tutorialState struct {
	Done       bool          `json:"done"`
	Tries      int           `json:"tries"`
	NonnoPlan  [3]fight.Card `json:"nonnoPlan"`
	RewardFish int           `json:"rewardFish"`
	RewardXP   int           `json:"rewardXp"`
}

func (s *Server) tutorialState(ctx context.Context, userID string) (tutorialState, error) {
	st := tutorialState{NonnoPlan: nonnoPlan, RewardFish: tutorialFish, RewardXP: tutorialXP}
	err := s.store.Pool().QueryRow(ctx, `SELECT tries, done_at IS NOT NULL FROM player_tutorial WHERE user_id = $1`, userID).Scan(&st.Tries, &st.Done)
	if errors.Is(err, pgx.ErrNoRows) {
		return st, nil
	}
	return st, err
}

// handleTutorial implements GET /api/v1/tutorial.
func (s *Server) handleTutorial(w http.ResponseWriter, r *http.Request) {
	st, err := s.tutorialState(r.Context(), UserFromContext(r.Context()).ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, st)
}

type tutorialFightRequest struct {
	Plan [3]fight.Card `json:"plan"`
}

type tutorialFightResponse struct {
	Result     string        `json:"result"`
	PhasesWon  int           `json:"phasesWon"`
	NonnoPlan  [3]fight.Card `json:"nonnoPlan"`
	Events     []fight.Event `json:"events"`
	HPA        int           `json:"hpA"`
	HPB        int           `json:"hpB"`
	Exchanges  int           `json:"exchanges"`
	Done       bool          `json:"done"`
	RewardFish int           `json:"rewardFish"` // paid by this fight (0 after the first win)
	RewardXP   int           `json:"rewardXp"`
}

// handleTutorialFight implements POST /api/v1/tutorial/fight.
func (s *Server) handleTutorialFight(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	if !s.hideoutActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return
	}
	var req tutorialFightRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<12)).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "plan must be three cards")
		return
	}
	for _, c := range req.Plan {
		if c != fight.CardRush && c != fight.CardGuard && c != fight.CardFeint {
			writeError(w, http.StatusBadRequest, CodeInvalidRequest, "plan must be three cards")
			return
		}
	}
	if err := s.hideout.Ensure(ctx, user.ID); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	o, won := tutorialOutcome(req.Plan)
	resp := tutorialFightResponse{
		Result: o.Result, PhasesWon: won, NonnoPlan: nonnoPlan, Events: o.Events,
		HPA: o.HPA, HPB: o.HPB, Exchanges: o.Exchanges,
	}

	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	var wasDone bool
	err = tx.QueryRow(ctx, `
		INSERT INTO player_tutorial (user_id, tries) VALUES ($1, 1)
		ON CONFLICT (user_id) DO UPDATE SET tries = player_tutorial.tries + 1
		RETURNING COALESCE((SELECT done_at IS NOT NULL FROM player_tutorial WHERE user_id = $1), false)`, user.ID).Scan(&wasDone)
	firstWin := err == nil && !wasDone && o.Result == fight.Win
	if firstWin {
		_, err = tx.Exec(ctx, `UPDATE player_tutorial SET done_at = now() WHERE user_id = $1`, user.ID)
		if err == nil {
			err = s.store.AddXP(ctx, tx, user.ID, tutorialXP)
		}
		if err == nil {
			if gerr := s.hideout.AddGoods(ctx, tx, user.ID, map[string]int64{hideout.Fish: tutorialFish}); gerr != nil && !errors.Is(gerr, pgx.ErrNoRows) {
				err = gerr
			}
		}
		resp.RewardFish, resp.RewardXP = tutorialFish, tutorialXP
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	resp.Done = wasDone || firstWin
	if firstWin {
		s.onGameEvent(ctx, user.ID, "tutorial_done")
	} else {
		s.funnelStep(ctx, user.ID, "tutorial_tried")
	}
	writeJSON(w, http.StatusOK, resp)
}

// tutorialTodo puts the tutorial on top of the "what now?" list until done.
func (s *Server) tutorialTodo(ctx context.Context, userID string) []todoItem {
	st, err := s.tutorialState(ctx, userID)
	if err != nil || st.Done {
		return nil
	}
	return []todoItem{{Key: todoTutorial, Href: "/tutorial", Urgent: true, rank: 1}}
}
