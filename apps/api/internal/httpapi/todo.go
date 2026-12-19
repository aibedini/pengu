package httpapi

import (
	"context"
	"net/http"
	"sort"
	"time"

	"pengu/internal/hideout"
)

// The "what now?" list: a short, ordered set of things the player can do
// right now, computed by the server from real state. The client shows the
// first few with its own words (fa.ts todoText) and links them by key.

// todoItem is one suggestion. Count is a number to show (tickets left,
// missions ready...), 0 when it has none.
type todoItem struct {
	Key    string `json:"key"`
	Href   string `json:"href"`
	Count  int    `json:"count,omitempty"`
	Urgent bool   `json:"urgent"`
	rank   int
}

// todo keys, in rough order of how much they matter.
const (
	todoTutorial       = "tutorial"        // the first-time tutorial fight is waiting
	todoPlanFight      = "plan_fight"      // tonight's opponent is known, plan not saved since
	todoStreak         = "streak"          // today's daily reward is waiting
	todoMentor         = "mentor"          // a mentor mission is done and can be claimed
	todoMissions       = "missions"        // fight missions ready to claim
	todoSeason         = "season"          // a season reward is waiting
	todoGodfather      = "godfather"       // the godfather favour can be claimed
	todoRevenge        = "revenge"         // someone asked you for revenge
	todoBuild          = "build"           // the build queue is empty and something is affordable
	todoResearch       = "research"        // a research is affordable
	todoCrewIdle       = "crew_idle"       // crew without a job
	todoStreet         = "street"          // street tickets left today
	todoFamilyHelp     = "family_help"     // family members asked for help
	todoBountyBoard    = "bounty_board"    // open bounties to hunt
	todoInvite         = "invite"          // invite rewards waiting
	todoJobs           = "jobs"            // energy is full
	todoBail           = "bail"            // a family member is in jail
	todoHeist          = "heist"           // the family plans a heist with a free seat
	todoEvent          = "event"           // a timed event is running
	todoEventClaim     = "event_claim"     // an event reward is waiting
	todoPass           = "pass"            // season pass tiers to claim
	todoGang           = "gang"            // the next street gang can be fought
	todoBoss           = "boss"            // district boss hits left today
	todoChest          = "chest"           // today's free chest is waiting
	todoBlocks         = "blocks"          // today's block money can be collected
	todoExpeditionBack = "expedition_back" // the penguin is back from a trip
	todoExpeditionIdle = "expedition_idle" // the penguin is at home, free to travel
)

// collectTodo gathers every suggestion; failures of one source are skipped
// so the list never breaks the home screen.
func (s *Server) collectTodo(ctx context.Context, userID string) []todoItem {
	var out []todoItem
	add := func(rank int, key, href string, count int, urgent bool) {
		out = append(out, todoItem{Key: key, Href: href, Count: count, Urgent: urgent, rank: rank})
	}

	for _, extra := range s.todoSources {
		for _, it := range extra(ctx, userID) {
			out = append(out, it)
		}
	}

	// Tonight's fight: the opponent is known and the plan can still change.
	if phase, _, _ := s.battlePhase(ctx, time.Now()); phase == PhasePlanning {
		if _, err := s.store.UpcomingPairedNight(ctx, userID); err == nil {
			add(10, todoPlanFight, "/battle/plan", 0, true)
		}
	}
	if p, err := s.progress.Profile(ctx, userID); err == nil && !p.Streak.ClaimedToday {
		add(20, todoStreak, "/missions", 0, p.Streak.Current >= 3)
	}
	if m, err := s.progress.Mentor(ctx, userID); err == nil && !m.Finished && m.Ready {
		add(25, todoMentor, "/missions", 0, false)
	}
	if b, err := s.progress.MissionBoard(ctx, userID); err == nil {
		n := 0
		for _, m := range append(append(b.Daily, b.Weekly...), b.Chest) {
			if m.Ready {
				n++
			}
		}
		if n > 0 {
			add(30, todoMissions, "/missions", n, false)
		}
	}
	if rewards, err := s.store.SeasonRewards(ctx, userID); err == nil {
		for _, r := range rewards {
			if r.ClaimedAt == nil {
				add(32, todoSeason, "/season", 0, false)
				break
			}
		}
	}
	if g, err := s.hideout.GodfatherStatus(ctx, userID); err == nil && g.Eligible && g.Claimed == nil {
		add(34, todoGodfather, "/godfather", 0, true)
	}
	if rs, err := s.store.ListRivalries(ctx, userID); err == nil {
		n := 0
		for _, r := range rs {
			if r.Incoming && r.Status == "PENDING" {
				n++
			}
		}
		if n > 0 {
			add(36, todoRevenge, "/war", n, false)
		}
	}
	if v, err := s.hideout.Get(ctx, userID); err == nil {
		if v.Queue == nil {
			for _, o := range v.Options {
				if o.Next == nil || o.NeedsHQ || (o.Level == 0 && (o.NeedsTech || len(o.Missing) > 0)) {
					continue
				}
				if hideout.CanAfford(v.Stock, o.Next.Cost) {
					add(40, todoBuild, "/hideout", 0, false)
					break
				}
			}
		}
		for _, t := range v.Techs {
			if !t.Researched && len(t.Missing) == 0 && v.Stock[hideout.Knowhow] >= t.Tech.Cost*hideout.Milli {
				add(50, todoResearch, "/research", 0, false)
				break
			}
		}
		if idle := v.Crew.Idle(); idle > 0 {
			add(55, todoCrewIdle, "/crew", idle, false)
		}
	}
	if used, _, err := s.store.DailyUsage(ctx, userID, s.gameDay(time.Now())); err == nil && used < StreetTicketsPerDay {
		add(60, todoStreet, "/street", StreetTicketsPerDay-used, false)
	}

	sort.SliceStable(out, func(i, j int) bool { return out[i].rank < out[j].rank })
	return out
}

// handleTodo implements GET /api/v1/todo.
func (s *Server) handleTodo(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	items := s.collectTodo(r.Context(), user.ID)
	if items == nil {
		items = []todoItem{}
	}
	if len(items) > 8 {
		items = items[:8]
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}
