package httpapi

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"pengu/internal/fight"
	"pengu/internal/hideout"
	"pengu/internal/social"
)

// Bounties («جایزه روی سر»). A player puts fish on the head of someone who
// fought them at night or raided them. Any other player may hunt that
// target once a game day: a street fight against the target's saved build
// (it uses a street ticket). A win takes every open bounty on the target,
// less a 10% cut that leaves the game. Fish only, never coins. Unclaimed
// bounties go back to whoever placed them after 72 hours.

const (
	BountyMinFish       = 50
	BountyMaxFish       = 1000
	BountyPlacePerDay   = 3
	BountyClaimsPerDay  = 3
	BountyHours         = 72
	BountyCutPct        = 10
	bountyNightLookback = 30 // days: met at night
	bountyRaidLookback  = 14 // days: raided you
	bountyLevelGap      = 3  // a hunter may not hunt a target more than 3 levels lower
)

// Bounty error codes.
const (
	CodeNotEligible   = "NOT_ELIGIBLE"
	CodeDailyLimit    = "DAILY_LIMIT"
	CodeAlreadyTried  = "ALREADY_TRIED"
	CodeNoBounty      = "NO_BOUNTY"
	CodeTooWeak       = "TARGET_TOO_WEAK"
	CodeAlreadyPlaced = "ALREADY_PLACED"
)

// bountyTargetsSQL lists who $1 may put a bounty on: night opponents of the
// last 30 days and raiders of the last 14 days.
const bountyTargetsSQL = `
	SELECT DISTINCT uid FROM (
		SELECT them.user_id AS uid
		  FROM fight_players me
		  JOIN fight_players them ON them.fight_id = me.fight_id AND them.user_id <> me.user_id
		  JOIN fights f ON f.id = me.fight_id
		 WHERE me.user_id = $1 AND f.night >= current_date - 30
		UNION
		SELECT attacker_id FROM raids WHERE defender_id = $1 AND created_at >= now() - interval '14 days'
	) t`

// expireBounties returns unclaimed bounties past their time to whoever
// placed them. Cheap when nothing is due.
func (s *Server) expireBounties(ctx context.Context) {
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	rows, err := tx.Query(ctx, `
		UPDATE bounties b SET status = 'EXPIRED', closed_at = now()
		  FROM users u
		 WHERE b.id IN (SELECT id FROM bounties WHERE status = 'OPEN' AND expires_at <= now()
		                ORDER BY expires_at LIMIT 50 FOR UPDATE SKIP LOCKED)
		   AND u.id = b.target_id
		RETURNING b.placer_id::text, b.fish, u.username::text`)
	if err != nil {
		return
	}
	type back struct {
		placer, target string
		fish           int
	}
	var due []back
	for rows.Next() {
		var b back
		if rows.Scan(&b.placer, &b.fish, &b.target) == nil {
			due = append(due, b)
		}
	}
	rows.Close()
	if len(due) == 0 {
		return
	}
	for _, b := range due {
		if err := s.hideout.AddGoods(ctx, tx, b.placer, map[string]int64{hideout.Fish: int64(b.fish)}); err != nil {
			return
		}
		_ = social.Notify(ctx, tx, b.placer, "bounty_expired", map[string]any{"target": b.target, "fish": b.fish})
	}
	_ = tx.Commit(ctx)
}

type bountyBoardRow struct {
	playerCard
	Fish       int       `json:"fish"`
	Bounties   int       `json:"bounties"`
	ExpiresAt  time.Time `json:"expiresAt"`
	TriedToday bool      `json:"triedToday"`
	CanHunt    bool      `json:"canHunt"`
}

type myBountyRow struct {
	ID        string    `json:"id"`
	Target    string    `json:"target"`
	Fish      int       `json:"fish"`
	Status    string    `json:"status"`
	Hunter    *string   `json:"hunter"`
	CreatedAt time.Time `json:"createdAt"`
	ExpiresAt time.Time `json:"expiresAt"`
}

type bountyTarget struct {
	playerCard
	Open bool `json:"open"` // you already have an open bounty on them
}

// dayBounds is the game day's [start, end) for counting daily limits.
func (s *Server) dayBounds(now time.Time) (time.Time, time.Time) {
	loc := s.gameTimezone()
	t := now.In(loc)
	start := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, loc)
	return start, start.AddDate(0, 0, 1)
}

// GET /bounties
func (s *Server) handleBounties(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	s.expireBounties(ctx)
	level := s.playerLevel(r, user.ID)
	day := s.gameDay(time.Now())
	start, _ := s.dayBounds(time.Now())

	rows, err := s.store.Pool().Query(ctx, `
		WITH open AS (
			SELECT target_id, sum(fish)::int AS fish, count(*)::int AS n, min(expires_at) AS exp
			  FROM bounties WHERE status = 'OPEN' AND placer_id <> $1 AND target_id <> $1
			 GROUP BY target_id
		)
		SELECT `+cardCols+`, open.fish, open.n, open.exp,
		       EXISTS (SELECT 1 FROM bounty_hunts bh WHERE bh.target_id = u.id AND bh.hunter_id = $1 AND bh.day = $3::date)
		  FROM open JOIN users u ON u.id = open.target_id `+cardJoins+`
		 ORDER BY open.fish DESC, open.exp LIMIT 30`, user.ID, s.seasonNow(), day)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	board := []bountyBoardRow{}
	for rows.Next() {
		var b bountyBoardRow
		if err := rows.Scan(&b.Username, &b.Level, &b.DistrictID, &b.DistrictName, &b.FamilyTag, &b.FamilyName,
			&b.SeasonPoints, &b.ActiveToday, &b.Fish, &b.Bounties, &b.ExpiresAt, &b.TriedToday); err != nil {
			rows.Close()
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
		finishCard(&b.playerCard, 0)
		b.CanHunt = !b.TriedToday && b.Level >= level-bountyLevelGap
		board = append(board, b)
	}
	rows.Close()

	mine := []myBountyRow{}
	mrows, err := s.store.Pool().Query(ctx, `
		SELECT b.id::text, t.username::text, b.fish, b.status, h.username::text, b.created_at, b.expires_at
		  FROM bounties b JOIN users t ON t.id = b.target_id LEFT JOIN users h ON h.id = b.hunter_id
		 WHERE b.placer_id = $1 AND (b.status = 'OPEN' OR b.closed_at > now() - interval '3 days')
		 ORDER BY b.created_at DESC LIMIT 20`, user.ID)
	if err == nil {
		for mrows.Next() {
			var m myBountyRow
			if mrows.Scan(&m.ID, &m.Target, &m.Fish, &m.Status, &m.Hunter, &m.CreatedAt, &m.ExpiresAt) == nil {
				mine = append(mine, m)
			}
		}
		mrows.Close()
	}

	targets := []bountyTarget{}
	trows, err := s.store.Pool().Query(ctx, `
		SELECT `+cardCols+`, EXISTS (SELECT 1 FROM bounties b WHERE b.placer_id = $1 AND b.target_id = u.id AND b.status = 'OPEN')
		  FROM (`+bountyTargetsSQL+`) e JOIN users u ON u.id = e.uid `+cardJoins+`
		 ORDER BY u.username LIMIT 50`, user.ID, s.seasonNow(), day)
	if err == nil {
		for trows.Next() {
			var t bountyTarget
			if trows.Scan(&t.Username, &t.Level, &t.DistrictID, &t.DistrictName, &t.FamilyTag, &t.FamilyName,
				&t.SeasonPoints, &t.ActiveToday, &t.Open) == nil {
				finishCard(&t.playerCard, 0)
				targets = append(targets, t)
			}
		}
		trows.Close()
	}

	var onMe, placedToday, claimsToday int
	_ = s.store.Pool().QueryRow(ctx, `SELECT COALESCE(sum(fish), 0)::int FROM bounties WHERE target_id = $1 AND status = 'OPEN'`, user.ID).Scan(&onMe)
	_ = s.store.Pool().QueryRow(ctx, `SELECT count(*) FROM bounties WHERE placer_id = $1 AND created_at >= $2`, user.ID, start).Scan(&placedToday)
	_ = s.store.Pool().QueryRow(ctx, `SELECT count(*) FROM bounty_hunts WHERE hunter_id = $1 AND day = $2::date AND fish > 0`, user.ID, day).Scan(&claimsToday)
	used, _, _ := s.store.DailyUsage(ctx, user.ID, day)

	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{
		"board": board, "mine": mine, "targets": targets, "onMe": onMe,
		"placeLeft": max(0, BountyPlacePerDay-placedToday), "claimsLeft": max(0, BountyClaimsPerDay-claimsToday),
		"ticketsLeft": max(0, StreetTicketsPerDay-used),
		"rules": map[string]int{"minFish": BountyMinFish, "maxFish": BountyMaxFish, "hours": BountyHours, "cutPct": BountyCutPct,
			"placePerDay": BountyPlacePerDay, "claimsPerDay": BountyClaimsPerDay},
	})
}

type placeBountyRequest struct {
	Target string `json:"target"`
	Fish   int    `json:"fish"`
}

// POST /bounties
func (s *Server) handlePlaceBounty(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	if s.familyLimited(w, user.ID) {
		return
	}
	var req placeBountyRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.Fish < BountyMinFish || req.Fish > BountyMaxFish {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "fish must be 50-1000")
		return
	}
	target, err := s.store.GetUserByUsername(ctx, req.Target)
	if err != nil {
		writeError(w, http.StatusNotFound, CodeNotFound, "no such player")
		return
	}
	var eligible bool
	if err := s.store.Pool().QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM (`+bountyTargetsSQL+`) e WHERE e.uid = $2)`,
		user.ID, target.ID).Scan(&eligible); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if same, _ := s.store.SameCluster(ctx, user.ID, target.ID); !eligible || same || target.ID == user.ID {
		writeError(w, http.StatusConflict, CodeNotEligible, "you can only put a bounty on someone who fought you at night or raided you lately")
		return
	}
	start, _ := s.dayBounds(time.Now())
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	// Lock the placer's row so two requests cannot both pass the daily count.
	if _, err := tx.Exec(ctx, `SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, user.ID); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	var open bool
	var placedToday int
	_ = tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM bounties WHERE placer_id = $1 AND target_id = $2 AND status = 'OPEN'),
		(SELECT count(*) FROM bounties WHERE placer_id = $1 AND created_at >= $3)`, user.ID, target.ID, start).Scan(&open, &placedToday)
	if open {
		writeError(w, http.StatusConflict, CodeAlreadyPlaced, "you already have a bounty on this player")
		return
	}
	if placedToday >= BountyPlacePerDay {
		writeError(w, http.StatusConflict, CodeDailyLimit, "three bounties a day")
		return
	}
	if err := s.hideout.TakeGoods(ctx, tx, user.ID, map[string]int64{hideout.Fish: int64(req.Fish)}); err != nil {
		if errors.Is(err, hideout.ErrInsufficientStock) {
			writeError(w, http.StatusConflict, CodeInsufficientStock, "not enough fish")
			return
		}
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	var id string
	if err := tx.QueryRow(ctx, `INSERT INTO bounties (placer_id, target_id, fish, expires_at)
		VALUES ($1, $2, $3, now() + make_interval(hours => $4)) RETURNING id::text`,
		user.ID, target.ID, req.Fish, BountyHours).Scan(&id); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	var total int
	_ = tx.QueryRow(ctx, `SELECT COALESCE(sum(fish), 0)::int FROM bounties WHERE target_id = $1 AND status = 'OPEN'`, target.ID).Scan(&total)
	_ = social.Notify(ctx, tx, target.ID, "bounty_placed", map[string]any{"fish": total})
	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	s.onGameEvent(ctx, user.ID, "bounty_placed")
	writeJSON(w, http.StatusOK, map[string]any{"id": id, "fish": req.Fish, "totalOnTarget": total})
}

type huntResponse struct {
	ID          string        `json:"id"` // the street fight, for sharing
	Result      string        `json:"result"`
	Bounty      int           `json:"bounty"` // fish taken from the bounties, after the cut
	Fish        int           `json:"fish"`   // the usual street fish
	XP          int           `json:"xp"`
	TicketsLeft int           `json:"ticketsLeft"`
	Target      ghostDTO      `json:"target"`
	Exchanges   int           `json:"exchanges"`
	HPA         int           `json:"hpA"`
	HPB         int           `json:"hpB"`
	Events      []fight.Event `json:"events"`
	Unlocked    []string      `json:"unlocked"`
}

// POST /bounties/{username}/hunt
func (s *Server) handleHuntBounty(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	if _, ok := requireIdempotencyKey(w, r); !ok {
		return
	}
	if s.familyLimited(w, user.ID) {
		return
	}
	s.expireBounties(ctx)
	target, err := s.store.GetUserByUsername(ctx, chi.URLParam(r, "username"))
	if err != nil {
		writeError(w, http.StatusNotFound, CodeNotFound, "no such player")
		return
	}
	if target.ID == user.ID {
		writeError(w, http.StatusConflict, CodeNotEligible, "you cannot hunt yourself")
		return
	}
	day := s.gameDay(time.Now())
	var open int
	var tried bool
	var claims int
	err = s.store.Pool().QueryRow(ctx, `SELECT
		(SELECT count(*) FROM bounties WHERE target_id = $1 AND status = 'OPEN' AND placer_id <> $2),
		EXISTS (SELECT 1 FROM bounty_hunts WHERE target_id = $1 AND hunter_id = $2 AND day = $3::date),
		(SELECT count(*) FROM bounty_hunts WHERE hunter_id = $2 AND day = $3::date AND fish > 0)`,
		target.ID, user.ID, day).Scan(&open, &tried, &claims)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	switch {
	case open == 0:
		writeError(w, http.StatusConflict, CodeNoBounty, "no open bounty on this player")
		return
	case tried:
		writeError(w, http.StatusConflict, CodeAlreadyTried, "one try a day for each target")
		return
	case claims >= BountyClaimsPerDay:
		writeError(w, http.StatusConflict, CodeDailyLimit, "three bounties a day")
		return
	}
	if same, _ := s.store.SameCluster(ctx, user.ID, target.ID); same {
		writeError(w, http.StatusConflict, CodeNotEligible, "linked accounts cannot hunt each other")
		return
	}
	level := s.playerLevel(r, user.ID)
	targetLevel := s.playerLevel(r, target.ID)
	if targetLevel < level-bountyLevelGap {
		writeError(w, http.StatusConflict, CodeTooWeak, "this target is too far below your level")
		return
	}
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
	them, _, err := s.store.GetFightBuild(ctx, target.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	them.UserID = target.ID
	them = them.Normalize(fight.PerkSlots(targetLevel))

	seed := randomSeed()
	o := fight.Simulate(seed, me, them)
	fish, xp := streetFishLoss, streetXPLoss
	switch o.Result {
	case fight.Win:
		fish, xp = streetFishWin, streetXPWin
	case fight.Draw:
		fish, xp = streetFishDraw, streetXPDraw
	}
	fish = s.boosted(ctx, EventBountyHunt, fish)

	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	// The hunt row is the once-a-day lock: a second request loses here.
	tag, err := tx.Exec(ctx, `INSERT INTO bounty_hunts (target_id, hunter_id, day, result) VALUES ($1, $2, $3::date, $4)
		ON CONFLICT DO NOTHING`, target.ID, user.ID, day, o.Result)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusConflict, CodeAlreadyTried, "one try a day for each target")
		return
	}
	targetID := target.ID
	fightID, err := s.store.InsertStreetFight(ctx, tx, user.ID, &targetID, target.Username, day, o.Result, seed,
		map[string]any{"player": me, "opponent": them, "bounty": true}, fish, xp)
	if err == nil {
		err = s.store.AddXP(ctx, tx, user.ID, xp)
	}
	paid := 0
	type claimed struct{ placer string }
	var placers []claimed
	if err == nil && o.Result == fight.Win {
		var rows pgx.Rows
		rows, err = tx.Query(ctx, `
			UPDATE bounties SET status = 'CLAIMED', hunter_id = $2, closed_at = now(), paid_fish = fish * (100 - $3) / 100
			 WHERE id IN (SELECT id FROM bounties WHERE target_id = $1 AND status = 'OPEN' AND placer_id <> $2 FOR UPDATE)
			RETURNING placer_id::text, paid_fish`, target.ID, user.ID, BountyCutPct)
		if err == nil {
			for rows.Next() {
				var c claimed
				var p int
				if rows.Scan(&c.placer, &p) == nil {
					paid += p
					placers = append(placers, c)
				}
			}
			rows.Close()
			err = rows.Err()
		}
		if err == nil && paid > 0 {
			_, err = tx.Exec(ctx, `UPDATE bounty_hunts SET fish = $4 WHERE target_id = $1 AND hunter_id = $2 AND day = $3::date`,
				target.ID, user.ID, day, paid)
		}
	}
	if err == nil {
		if gerr := s.hideout.AddGoods(ctx, tx, user.ID, map[string]int64{hideout.Fish: int64(fish + paid)}); gerr != nil && !errors.Is(gerr, pgx.ErrNoRows) {
			err = gerr
		}
	}
	if err == nil {
		if paid > 0 {
			_ = social.Notify(ctx, tx, target.ID, "bounty_claimed", map[string]any{"hunter": user.Username, "fish": paid})
			seen := map[string]bool{}
			for _, c := range placers {
				if !seen[c.placer] {
					seen[c.placer] = true
					_ = social.Notify(ctx, tx, c.placer, "bounty_paid", map[string]any{"hunter": user.Username, "target": target.Username})
				}
			}
		} else if o.Result != fight.Win {
			_ = social.Notify(ctx, tx, target.ID, "bounty_defended", map[string]any{"hunter": user.Username})
		}
		err = tx.Commit(ctx)
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	s.onGameEvent(ctx, user.ID, "street_fought")
	if o.Result == fight.Win {
		pts := 3
		if paid > 0 {
			pts += 5
		}
		s.addEventPoints(ctx, user.ID, EventBountyHunt, pts)
	} else {
		s.addEventPoints(ctx, user.ID, EventBountyHunt, 1)
	}
	writeJSON(w, http.StatusOK, huntResponse{
		ID: fightID, Result: o.Result, Bounty: paid, Fish: fish, XP: xp, TicketsLeft: StreetTicketsPerDay - used,
		Target: ghostDTO{Username: target.Username, Level: targetLevel}, Exchanges: o.Exchanges, HPA: o.HPA, HPB: o.HPB,
		Events: o.Events, Unlocked: append([]string{}, fight.Newly(before, after)...),
	})
}

// bountyTodo puts huntable bounties on the "what now?" list while street
// tickets are left.
func (s *Server) bountyTodo(ctx context.Context, userID string) []todoItem {
	day := s.gameDay(time.Now())
	used, _, err := s.store.DailyUsage(ctx, userID, day)
	if err != nil || used >= StreetTicketsPerDay {
		return nil
	}
	var n int
	if err := s.store.Pool().QueryRow(ctx, `
		SELECT count(DISTINCT b.target_id) FROM bounties b
		 WHERE b.status = 'OPEN' AND b.expires_at > now() AND b.placer_id <> $1 AND b.target_id <> $1
		   AND NOT EXISTS (SELECT 1 FROM bounty_hunts bh WHERE bh.target_id = b.target_id AND bh.hunter_id = $1 AND bh.day = $2::date)`,
		userID, day).Scan(&n); err != nil || n == 0 {
		return nil
	}
	return []todoItem{{Key: todoBountyBoard, Href: "/bounties", Count: n, rank: 58}}
}

func (s *Server) mountBountyRoutes(r chi.Router) {
	r.Group(func(r chi.Router) {
		r.Use(s.requireAuth)
		r.Get("/bounties", s.handleBounties)
		r.Post("/bounties", s.handlePlaceBounty)
		r.Post("/bounties/{username}/hunt", s.handleHuntBounty)
	})
}
