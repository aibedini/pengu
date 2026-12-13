package httpapi

import (
	"crypto/rand"
	"encoding/binary"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"pengu/internal/fight"
	"pengu/internal/hideout"
	"pengu/internal/league"
	"pengu/internal/store"
)

// Daily limits and rewards. Street fights and the sandbox never touch coins.
const (
	StreetTicketsPerDay  = 5
	SandboxRunsPerDay    = 30
	SandboxSimsPerRun    = 100
	streetFishWin        = 15
	streetFishDraw       = 10
	streetFishLoss       = 5
	streetXPWin          = 8
	streetXPDraw         = 5
	streetXPLoss         = 3
	seasonLeaderboardTop = 20
)

// Practice dummies: the four public sparring partners.
var dummies = map[string]fight.Build{
	"heavy":    dummy("bruiser", [3]fight.Card{fight.CardRush, fight.CardRush, fight.CardFeint}),
	"fast":     dummy("speedster", [3]fight.Card{fight.CardFeint, fight.CardRush, fight.CardGuard}),
	"clever":   dummy("trickster", [3]fight.Card{fight.CardFeint, fight.CardFeint, fight.CardGuard}),
	"balanced": dummy("balanced", [3]fight.Card{fight.CardGuard, fight.CardFeint, fight.CardRush}),
}

func dummy(archetype string, plan [3]fight.Card) fight.Build {
	b := fight.ArchetypeBuild(archetype, plan, fight.TriggerOpponentLow)
	b.UserID = "dummy-" + archetype
	return b
}

func randomSeed() int64 {
	var buf [8]byte
	_, _ = rand.Read(buf[:])
	return int64(binary.BigEndian.Uint64(buf[:]) >> 1)
}

func (s *Server) gameDay(now time.Time) string { return now.In(s.gameTimezone()).Format("2006-01-02") }

func (s *Server) playerLevel(r *http.Request, userID string) int {
	if ps, err := s.store.GetPlayerStats(r.Context(), userID); err == nil {
		return ps.Level
	}
	return 1
}

// --- Season ---

type seasonResponse struct {
	Season     int              `json:"season"`
	StartsOn   string           `json:"startsOn"`
	EndsOn     string           `json:"endsOn"`
	NightsLeft int              `json:"nightsLeft"`
	Me         store.Standing   `json:"me"`
	Placement  league.Placement `json:"placement"`
	Top        []seasonTopEntry `json:"top"`
	// IfEndedNow is the reward the player would get if the season ended
	// tonight (null until they have MinSeasonFights fights).
	IfEndedNow  *league.Reward       `json:"ifEndedNow"`
	FightsToGo  int                  `json:"fightsToQualify"`
	Rewards     []store.SeasonReward `json:"rewards"` // past seasons, newest first (badges)
	RewardTable []rewardTableRow     `json:"rewardTable"`
}

type rewardTableRow struct {
	League string `json:"league"`
	Fish   int64  `json:"fish"`
	XP     int    `json:"xp"`
}

type seasonTopEntry struct {
	store.Standing
	Placement league.Placement `json:"placement"`
}

// handleSeason implements GET /season: the current season, the player's
// league points, league and division, and the top of the ladder.
func (s *Server) handleSeason(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	today := s.gameDay(time.Now())
	season := league.SeasonOf(today)
	first, last := league.SeasonBounds(season)
	t, _ := time.Parse("2006-01-02", today)
	me, cityRank, err := s.store.SeasonStanding(ctx, season, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	top, err := s.store.SeasonTop(ctx, season, seasonLeaderboardTop)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	resp := seasonResponse{
		Season: season, StartsOn: first.Format("2006-01-02"), EndsOn: last.Format("2006-01-02"),
		NightsLeft: max(0, int(last.Sub(t).Hours()/24)+1),
		Me:         me, Placement: league.Place(me.Points, cityRank), Top: []seasonTopEntry{},
	}
	for _, st := range top {
		rank := 0
		if st.Points >= 3*league.LeaguePoints {
			rank = st.Rank
		}
		resp.Top = append(resp.Top, seasonTopEntry{Standing: st, Placement: league.Place(st.Points, rank)})
	}
	fights := me.Wins + me.Losses + me.Draws
	if rw, ok := league.SeasonReward(resp.Placement, me.Rank, fights); ok {
		resp.IfEndedNow = &rw
	} else {
		resp.FightsToGo = league.MinSeasonFights - fights
	}
	for _, l := range []string{league.Street, league.Alley, league.District, league.City, league.Godfather} {
		rw, _ := league.SeasonReward(league.Placement{League: l, Division: 3}, 0, league.MinSeasonFights)
		resp.RewardTable = append(resp.RewardTable, rewardTableRow{League: l, Fish: rw.Fish, XP: rw.XP})
	}
	if resp.Rewards, err = s.store.SeasonRewards(ctx, user.ID); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

// --- Street fights ---

type streetResponse struct {
	TicketsLeft int                    `json:"ticketsLeft"`
	TicketsMax  int                    `json:"ticketsMax"`
	Recent      []store.StreetFightRow `json:"recent"`
}

// handleStreet implements GET /street: today's tickets and recent fights.
func (s *Server) handleStreet(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	used, _, err := s.store.DailyUsage(r.Context(), user.ID, s.gameDay(time.Now()))
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	recent, err := s.store.RecentStreetFights(r.Context(), user.ID, 10)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, streetResponse{TicketsLeft: max(0, StreetTicketsPerDay-used), TicketsMax: StreetTicketsPerDay, Recent: recent})
}

type streetFightResponse struct {
	ID          string        `json:"id"`
	Result      string        `json:"result"`
	Fish        int           `json:"fish"`
	XP          int           `json:"xp"`
	TicketsLeft int           `json:"ticketsLeft"`
	Ghost       ghostDTO      `json:"ghost"`
	Exchanges   int           `json:"exchanges"`
	HPA         int           `json:"hpA"`
	HPB         int           `json:"hpB"`
	Events      []fight.Event `json:"events"`
	// Unlocked lists ladder steps this fight unlocked (FEINT, FINISHERS).
	Unlocked []string `json:"unlocked"`
}

type ghostDTO struct {
	Username string `json:"username"`
	Level    int    `json:"level"`
}

// handleStreetFight implements POST /street/fight: one daytime fight
// against a "ghost" (another fighter's saved build). Fish and XP only.
func (s *Server) handleStreetFight(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	if _, ok := requireIdempotencyKey(w, r); !ok {
		return
	}
	day := s.gameDay(time.Now())
	level := s.playerLevel(r, user.ID)
	used, ok, err := s.store.UseDailyTicket(ctx, user.ID, day, "street", StreetTicketsPerDay)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if !ok {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "no street tickets left today")
		return
	}
	me, _, err := s.store.GetFightBuild(ctx, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	me.UserID = user.ID
	nights, streets, err := s.store.FightCounts(ctx, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	before, _ := fight.UnlocksFor(level, nights, streets)
	after, _ := fight.UnlocksFor(level, nights, streets+1)
	me = before.Fit(me.Normalize(fight.PerkSlots(level)))

	g, found, err := s.store.PickGhost(ctx, user.ID, level)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	var ghostID *string
	if found {
		ghostID = &g.UserID
		g.Build.UserID = g.UserID
		g.Build = g.Build.Normalize(fight.PerkSlots(g.Level))
	} else {
		g = store.Ghost{Username: "balanced", Level: 1, Build: dummies["balanced"]}
	}

	seed := randomSeed()
	o := fight.Simulate(seed, me, g.Build)
	fish, xp := streetFishLoss, streetXPLoss
	switch o.Result {
	case fight.Win:
		fish, xp = streetFishWin, streetXPWin
	case fight.Draw:
		fish, xp = streetFishDraw, streetXPDraw
	}
	fish = s.boosted(ctx, EventStreetFish, fish)

	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	id, err := s.store.InsertStreetFight(ctx, tx, user.ID, ghostID, g.Username, day, o.Result, seed,
		map[string]any{"player": me, "opponent": g.Build}, fish, xp)
	if err == nil {
		err = s.store.AddXP(ctx, tx, user.ID, xp)
	}
	if err == nil {
		if gerr := s.hideout.AddGoods(ctx, tx, user.ID, map[string]int64{hideout.Fish: int64(fish)}); gerr != nil && !errors.Is(gerr, pgx.ErrNoRows) {
			err = gerr
		}
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	s.onGameEvent(ctx, user.ID, "street_fought")
	s.addEventPoints(ctx, user.ID, EventStreetFish, streetEventPoints(o.Result))
	writeJSON(w, http.StatusOK, streetFightResponse{
		ID: id, Result: o.Result, Fish: fish, XP: xp, TicketsLeft: StreetTicketsPerDay - used,
		Ghost: ghostDTO{Username: g.Username, Level: g.Level}, Exchanges: o.Exchanges, HPA: o.HPA, HPB: o.HPB,
		Events: o.Events, Unlocked: append([]string{}, fight.Newly(before, after)...),
	})
}

// --- Sandbox ---

type sandboxRequest struct {
	Build fight.Build `json:"build"`
	Dummy string      `json:"dummy"`
}

type sandboxResponse struct {
	Dummy     string        `json:"dummy"`
	Runs      int           `json:"runs"`
	WinRate   float64       `json:"winRate"`
	DrawRate  float64       `json:"drawRate"`
	RunsLeft  int           `json:"runsLeft"`
	Sample    string        `json:"sampleResult"`
	Events    []fight.Event `json:"events"`
	Exchanges int           `json:"exchanges"`
}

// handleSandbox implements POST /battle/sandbox: try a (possibly unsaved)
// build against one of four public dummies, 100 fights, for learning only.
// It never uses tonight's real opponent, so nights stay unpredictable.
func (s *Server) handleSandbox(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	var req sandboxRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	opp, ok := dummies[req.Dummy]
	if !ok {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "dummy must be heavy, fast, clever or balanced")
		return
	}
	if req.Build.Perks == nil {
		req.Build.Perks = []fight.Perk{}
	}
	if err := req.Build.Validate(fight.PerkSlots(s.playerLevel(r, user.ID))); err != nil {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, err.Error())
		return
	}
	used, ok, err := s.store.UseDailyTicket(ctx, user.ID, s.gameDay(time.Now()), "sandbox", SandboxRunsPerDay)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if !ok {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "no practice runs left today")
		return
	}
	req.Build.UserID = user.ID
	tally := fight.Run(req.Build, opp, SandboxSimsPerRun, randomSeed())
	sample := fight.Simulate(randomSeed(), req.Build, opp)
	writeJSON(w, http.StatusOK, sandboxResponse{
		Dummy: req.Dummy, Runs: tally.Fights, WinRate: tally.WinRateA(), DrawRate: tally.DrawRate(),
		RunsLeft: SandboxRunsPerDay - used, Sample: sample.Result, Events: sample.Events, Exchanges: sample.Exchanges,
	})
}

// handleClaimSeasonReward implements POST /season/rewards/{season}/claim:
// pays a closed season's fish and XP (never coins). Exactly once.
func (s *Server) handleClaimSeasonReward(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	season, err := strconv.Atoi(chi.URLParam(r, "season"))
	if err != nil || season < 1 {
		writeError(w, http.StatusNotFound, CodeNotFound, "season not found")
		return
	}
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	rw, err := s.store.ClaimSeasonReward(ctx, tx, user.ID, season)
	if errors.Is(err, store.ErrRewardClaimed) {
		writeError(w, http.StatusConflict, CodeAlreadyClaimed, "no unclaimed reward for that season")
		return
	}
	if err == nil {
		err = s.store.AddXP(ctx, tx, user.ID, rw.XP)
	}
	if err == nil {
		if gerr := s.hideout.AddGoods(ctx, tx, user.ID, map[string]int64{hideout.Fish: rw.Fish}); gerr != nil && !errors.Is(gerr, pgx.ErrNoRows) {
			err = gerr
		}
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	s.onGameEvent(ctx, user.ID, "season_reward_claimed")
	writeJSON(w, http.StatusOK, rw)
}
