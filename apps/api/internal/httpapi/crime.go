package httpapi

import (
	"context"
	"errors"
	"math/rand/v2"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"pengu/internal/hideout"
	"pengu/internal/social"
)

// Crime jobs («کار خلاف»), heat («داغی»), police and bail («وثیقه»).
//
// Jobs cost energy, which refills by itself (1 every 30 minutes, at most
// 10) and is never sold. A job pays fish and goods, never coins; its odds
// come from the crew (muscle and lookouts count most). Five wins master a
// job; mastering every job of a chapter finishes the chapter, pays its
// reward and opens the next one (the story the client tells).
//
// Every job and every raid makes the player hotter. From heat 30 the
// police may catch them on a job: the boss sits in jail for 1-5 hours,
// with no jobs and no raids, until the time is up or someone pays bail
// (themselves, or anyone in their family). Night fights never look at
// heat or jail.

const (
	crimeMaxEnergy   = 10
	crimeEnergyEvery = 30 * time.Minute
	crimeHeatEvery   = 30 * time.Minute // heat falls 1 per 30 minutes
	crimeBustFrom    = 30
	crimeBustMax     = 35 // percent
	crimeMastery     = 5
	crimeBailPerHour = 60 // fish per started hour left
	crimeRaidHeat    = 10
)

// Crime error codes.
const (
	CodeJailed    = "JAILED"
	CodeNoEnergy  = "NO_ENERGY"
	CodeLocked    = "LOCKED"
	CodeNotInJail = "NOT_IN_JAIL"
)

type crimeJob struct {
	Key     string           `json:"key"`
	Chapter int              `json:"chapter"`
	Energy  int              `json:"energy"`
	Diff    int              `json:"-"`
	FishMin int              `json:"fishMin"`
	FishMax int              `json:"fishMax"`
	Goods   map[string]int64 `json:"goods"`
	XP      int              `json:"xp"`
	Heat    int              `json:"heat"`
}

type crimeChapter struct {
	N           int              `json:"n"`
	MinLevel    int              `json:"minLevel"`
	RewardFish  int              `json:"rewardFish"`
	RewardGoods map[string]int64 `json:"rewardGoods"`
}

var crimeChapters = []crimeChapter{
	{1, 1, 200, map[string]int64{}},
	{2, 3, 400, map[string]int64{hideout.Pearls: 5}},
	{3, 6, 700, map[string]int64{hideout.Contraband: 10}},
	{4, 10, 1200, map[string]int64{hideout.Pearls: 15}},
	{5, 15, 2000, map[string]int64{hideout.Arms: 20}},
}

var crimeJobs = []crimeJob{
	// 1: the docks
	{"fish_crates", 1, 1, 0, 15, 25, nil, 2, 2},
	{"dock_toll", 1, 2, 1, 30, 50, nil, 4, 4},
	{"smuggle_ice", 1, 2, 2, 10, 15, map[string]int64{hideout.Ice: 15}, 4, 5},
	{"harbor_boss", 1, 3, 3, 60, 90, map[string]int64{hideout.Contraband: 3}, 6, 8},
	// 2: the night market
	{"pickpocket", 2, 1, 3, 25, 35, nil, 3, 3},
	{"fake_pearls", 2, 2, 4, 10, 20, map[string]int64{hideout.Pearls: 4}, 5, 5},
	{"protection", 2, 3, 5, 70, 100, nil, 7, 7},
	{"card_game", 2, 3, 6, 90, 130, nil, 8, 9},
	// 3: the ice warehouse
	{"night_shift", 3, 2, 6, 50, 70, map[string]int64{hideout.Ice: 25}, 6, 5},
	{"cold_cash", 3, 3, 7, 100, 140, nil, 8, 8},
	{"crate_swap", 3, 3, 8, 40, 60, map[string]int64{hideout.Contraband: 8}, 9, 9},
	{"warehouse_heist", 3, 4, 9, 160, 220, map[string]int64{hideout.Arms: 3}, 12, 12},
	// 4: the pearl casino
	{"loaded_dice", 4, 2, 9, 80, 110, nil, 9, 6},
	{"vip_table", 4, 3, 10, 140, 190, map[string]int64{hideout.Pearls: 6}, 11, 9},
	{"vault_codes", 4, 4, 11, 200, 260, nil, 14, 12},
	{"casino_night", 4, 4, 12, 240, 320, map[string]int64{hideout.Pearls: 10}, 16, 14},
	// 5: city hall
	{"permits", 5, 3, 12, 160, 220, nil, 14, 8},
	{"council_vote", 5, 3, 13, 200, 260, map[string]int64{hideout.Contraband: 12}, 16, 10},
	{"police_files", 5, 4, 14, 260, 340, nil, 18, 14},
	{"mayor_deal", 5, 5, 15, 380, 480, map[string]int64{hideout.Arms: 8}, 24, 18},
}

func crimeJobByKey(key string) (crimeJob, bool) {
	for _, j := range crimeJobs {
		if j.Key == key {
			return j, true
		}
	}
	return crimeJob{}, false
}

// crimeChance is the success percent of a job for a crew.
func crimeChance(c hideout.Crew, diff int) int {
	score := (c.Muscle+c.Lookouts)/3 + c.Runners/6
	return min(95, max(20, 55+5*(score-diff)))
}

// bustChance is the percent of being caught on a job at this heat.
func bustChance(heat int, c hideout.Crew) int {
	if heat < crimeBustFrom {
		return 0
	}
	return min(crimeBustMax, max(0, heat/3-c.Lookouts/2))
}

type crimeState struct {
	Energy    int
	EnergyAt  time.Time
	Heat      int
	HeatAt    time.Time
	JailUntil *time.Time
	JailCount int
}

// settle applies refill, cooling and served jail time up to now.
func (c *crimeState) settle(now time.Time) {
	if c.Energy >= crimeMaxEnergy {
		c.EnergyAt = now
	} else if n := int(now.Sub(c.EnergyAt) / crimeEnergyEvery); n > 0 {
		c.Energy = min(crimeMaxEnergy, c.Energy+n)
		if c.Energy == crimeMaxEnergy {
			c.EnergyAt = now
		} else {
			c.EnergyAt = c.EnergyAt.Add(time.Duration(n) * crimeEnergyEvery)
		}
	}
	if c.Heat == 0 {
		c.HeatAt = now
	} else if n := int(now.Sub(c.HeatAt) / crimeHeatEvery); n > 0 {
		c.Heat = max(0, c.Heat-n)
		c.HeatAt = c.HeatAt.Add(time.Duration(n) * crimeHeatEvery)
	}
	if c.JailUntil != nil && !now.Before(*c.JailUntil) {
		c.JailUntil = nil
	}
}

func (c *crimeState) addHeat(n int, now time.Time) {
	if c.Heat == 0 {
		c.HeatAt = now
	}
	c.Heat = min(100, c.Heat+n)
}

func bailFish(until *time.Time, now time.Time) int {
	if until == nil || !now.Before(*until) {
		return 0
	}
	hours := int((until.Sub(now) + time.Hour - 1) / time.Hour)
	return hours * crimeBailPerHour
}

const crimeCols = `energy, energy_at, heat, heat_at, jail_until, jail_count`

func scanCrime(row pgx.Row) (crimeState, error) {
	var c crimeState
	err := row.Scan(&c.Energy, &c.EnergyAt, &c.Heat, &c.HeatAt, &c.JailUntil, &c.JailCount)
	return c, err
}

func lockCrime(ctx context.Context, tx pgx.Tx, userID string, now time.Time) (crimeState, error) {
	if _, err := tx.Exec(ctx, `INSERT INTO player_crime (user_id) VALUES ($1) ON CONFLICT DO NOTHING`, userID); err != nil {
		return crimeState{}, err
	}
	c, err := scanCrime(tx.QueryRow(ctx, `SELECT `+crimeCols+` FROM player_crime WHERE user_id = $1 FOR UPDATE`, userID))
	if err != nil {
		return c, err
	}
	c.settle(now)
	return c, nil
}

func saveCrime(ctx context.Context, tx pgx.Tx, userID string, c crimeState) error {
	_, err := tx.Exec(ctx, `UPDATE player_crime SET energy = $2, energy_at = $3, heat = $4, heat_at = $5, jail_until = $6, jail_count = $7
		WHERE user_id = $1`, userID, c.Energy, c.EnergyAt, c.Heat, c.HeatAt, c.JailUntil, c.JailCount)
	return err
}

// readCrime is the settled state without a lock (fresh players are full).
func (s *Server) readCrime(ctx context.Context, userID string) crimeState {
	now := time.Now()
	c, err := scanCrime(s.store.Pool().QueryRow(ctx, `SELECT `+crimeCols+` FROM player_crime WHERE user_id = $1`, userID))
	if err != nil {
		return crimeState{Energy: crimeMaxEnergy, EnergyAt: now, HeatAt: now}
	}
	c.settle(now)
	return c
}

// jailedUntil reports whether the player is in jail right now.
func (s *Server) jailedUntil(ctx context.Context, userID string) *time.Time {
	return s.readCrime(ctx, userID).JailUntil
}

// addRaidHeat warms a raider up (less with lawyers); best effort.
func (s *Server) addRaidHeat(ctx context.Context, userID string, cutPct int) {
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	now := time.Now()
	c, err := lockCrime(ctx, tx, userID, now)
	if err != nil {
		return
	}
	c.addHeat(crimeRaidHeat*(100-cutPct)/100, now)
	if saveCrime(ctx, tx, userID, c) == nil {
		_ = tx.Commit(ctx)
	}
}

type jobsChapterDTO struct {
	crimeChapter
	Unlocked bool        `json:"unlocked"`
	Done     bool        `json:"done"`
	Jobs     []jobRowDTO `json:"jobs"`
}

type jobRowDTO struct {
	crimeJob
	Chance   int  `json:"chance"`
	Wins     int  `json:"wins"`
	Mastered bool `json:"mastered"`
}

type jailedMate struct {
	Username  string    `json:"username"`
	JailUntil time.Time `json:"jailUntil"`
	Bail      int       `json:"bail"`
}

// crimeProgress loads wins per job and finished chapters.
func (s *Server) crimeProgress(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, userID string) (map[string]int, map[int]bool, error) {
	wins := map[string]int{}
	rows, err := q.Query(ctx, `SELECT job, wins FROM player_jobs WHERE user_id = $1`, userID)
	if err != nil {
		return nil, nil, err
	}
	for rows.Next() {
		var k string
		var n int
		if rows.Scan(&k, &n) == nil {
			wins[k] = n
		}
	}
	rows.Close()
	done := map[int]bool{}
	rows, err = q.Query(ctx, `SELECT chapter FROM player_chapters WHERE user_id = $1`, userID)
	if err != nil {
		return nil, nil, err
	}
	for rows.Next() {
		var n int
		if rows.Scan(&n) == nil {
			done[n] = true
		}
	}
	rows.Close()
	return wins, done, nil
}

func chapterUnlocked(ch crimeChapter, level int, done map[int]bool) bool {
	return level >= ch.MinLevel && (ch.N == 1 || done[ch.N-1])
}

// GET /jobs
func (s *Server) handleJobs(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	now := time.Now()
	c := s.readCrime(ctx, user.ID)
	wins, done, err := s.crimeProgress(ctx, s.store.Pool(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	var crew hideout.Crew
	if v, err := s.hideout.Get(ctx, user.ID); err == nil {
		crew = v.Crew
	}
	level := s.playerLevel(r, user.ID)
	chapters := []jobsChapterDTO{}
	for _, ch := range crimeChapters {
		d := jobsChapterDTO{crimeChapter: ch, Unlocked: chapterUnlocked(ch, level, done), Done: done[ch.N], Jobs: []jobRowDTO{}}
		for _, j := range crimeJobs {
			if j.Chapter != ch.N {
				continue
			}
			d.Jobs = append(d.Jobs, jobRowDTO{crimeJob: j, Chance: crimeChance(crew, j.Diff), Wins: wins[j.Key], Mastered: wins[j.Key] >= crimeMastery})
		}
		chapters = append(chapters, d)
	}
	var next *time.Time
	if c.Energy < crimeMaxEnergy {
		t := c.EnergyAt.Add(crimeEnergyEvery)
		next = &t
	}
	mates := []jailedMate{}
	rows, err := s.store.Pool().Query(ctx, `
		SELECT u.username::text, pc.jail_until FROM family_members me
		  JOIN family_members fm ON fm.family_id = me.family_id AND fm.user_id <> me.user_id
		  JOIN player_crime pc ON pc.user_id = fm.user_id AND pc.jail_until > now()
		  JOIN users u ON u.id = fm.user_id
		 WHERE me.user_id = $1 ORDER BY pc.jail_until`, user.ID)
	if err == nil {
		for rows.Next() {
			var m jailedMate
			if rows.Scan(&m.Username, &m.JailUntil) == nil {
				m.Bail = bailFish(&m.JailUntil, now)
				mates = append(mates, m)
			}
		}
		rows.Close()
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{
		"energy": c.Energy, "maxEnergy": crimeMaxEnergy, "nextEnergyAt": next,
		"heat": c.Heat, "bustPct": bustChance(c.Heat, crew), "jailUntil": c.JailUntil, "bail": bailFish(c.JailUntil, now),
		"chapters": chapters, "familyJailed": mates, "mastery": crimeMastery,
	})
}

type jobResult struct {
	Outcome      string           `json:"outcome"` // SUCCESS, FAIL or BUSTED
	Fish         int              `json:"fish"`
	Goods        map[string]int64 `json:"goods"`
	XP           int              `json:"xp"`
	Energy       int              `json:"energy"`
	Heat         int              `json:"heat"`
	JailUntil    *time.Time       `json:"jailUntil"`
	Wins         int              `json:"wins"`
	Mastered     bool             `json:"mastered"` // this run mastered the job
	ChapterDone  int              `json:"chapterDone"`
	ChapterFish  int              `json:"chapterFish"`
	ChapterGoods map[string]int64 `json:"chapterGoods"`
}

// POST /jobs/{key}
func (s *Server) handleDoJob(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	if s.familyLimited(w, user.ID) {
		return
	}
	job, ok := crimeJobByKey(chi.URLParam(r, "key"))
	if !ok {
		writeError(w, http.StatusNotFound, CodeNotFound, "no such job")
		return
	}
	level := s.playerLevel(r, user.ID)
	var crew hideout.Crew
	if v, err := s.hideout.Get(ctx, user.ID); err == nil {
		crew = v.Crew
	}
	mult := s.eventMult(ctx, EventJobFish)
	now := time.Now()
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	c, err := lockCrime(ctx, tx, user.ID, now)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	wins, done, err := s.crimeProgress(ctx, tx, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	ch := crimeChapters[job.Chapter-1]
	switch {
	case !chapterUnlocked(ch, level, done):
		writeError(w, http.StatusConflict, CodeLocked, "this chapter is still locked")
		return
	case c.JailUntil != nil:
		writeError(w, http.StatusConflict, CodeJailed, "you are in jail")
		return
	case c.Energy < job.Energy:
		writeError(w, http.StatusConflict, CodeNoEnergy, "not enough energy")
		return
	}
	if c.Energy >= crimeMaxEnergy {
		c.EnergyAt = now
	}
	c.Energy -= job.Energy

	res := jobResult{Goods: map[string]int64{}, ChapterGoods: map[string]int64{}}
	if rand.IntN(100) < bustChance(c.Heat, crew) {
		hours := min(5, 1+c.Heat/25)
		until := now.Add(time.Duration(hours) * time.Hour)
		c.JailUntil, c.Heat, c.HeatAt = &until, 20, now
		c.JailCount++
		res.Outcome = "BUSTED"
	} else if rand.IntN(100) < crimeChance(crew, job.Diff) {
		res.Outcome = "SUCCESS"
		res.Fish = (job.FishMin + rand.IntN(job.FishMax-job.FishMin+1)) * mult / 100
		for k, v := range job.Goods {
			res.Goods[k] = v
		}
		res.XP = job.XP
		c.addHeat(job.Heat, now)
	} else {
		res.Outcome = "FAIL"
		c.addHeat(job.Heat/2, now)
	}
	won := 0
	if res.Outcome == "SUCCESS" {
		won = 1
	}
	if err := tx.QueryRow(ctx, `INSERT INTO player_jobs (user_id, job, wins, tries) VALUES ($1, $2, $3, 1)
		ON CONFLICT (user_id, job) DO UPDATE SET wins = player_jobs.wins + $3, tries = player_jobs.tries + 1
		RETURNING wins`, user.ID, job.Key, won).Scan(&res.Wins); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	res.Mastered = won == 1 && res.Wins == crimeMastery
	if res.Mastered && !done[ch.N] {
		wins[job.Key] = res.Wins
		all := true
		for _, j := range crimeJobs {
			if j.Chapter == ch.N && wins[j.Key] < crimeMastery {
				all = false
			}
		}
		if all {
			tag, err := tx.Exec(ctx, `INSERT INTO player_chapters (user_id, chapter) VALUES ($1, $2) ON CONFLICT DO NOTHING`, user.ID, ch.N)
			if err != nil {
				writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
				return
			}
			if tag.RowsAffected() == 1 {
				res.ChapterDone, res.ChapterFish = ch.N, ch.RewardFish
				for k, v := range ch.RewardGoods {
					res.ChapterGoods[k] = v
				}
			}
		}
	}
	pay := map[string]int64{}
	if f := res.Fish + res.ChapterFish; f > 0 {
		pay[hideout.Fish] = int64(f)
	}
	for k, v := range res.Goods {
		pay[k] += v
	}
	for k, v := range res.ChapterGoods {
		pay[k] += v
	}
	if len(pay) > 0 {
		if err := s.hideout.AddGoods(ctx, tx, user.ID, pay); err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
	}
	if res.XP > 0 {
		if err := s.store.AddXP(ctx, tx, user.ID, res.XP); err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
	}
	if err := saveCrime(ctx, tx, user.ID, c); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if res.Outcome == "BUSTED" {
		// The family hears about it, so someone can pay bail.
		rows, err := tx.Query(ctx, `SELECT fm.user_id::text FROM family_members me
			JOIN family_members fm ON fm.family_id = me.family_id AND fm.user_id <> me.user_id WHERE me.user_id = $1`, user.ID)
		if err == nil {
			var ids []string
			for rows.Next() {
				var id string
				if rows.Scan(&id) == nil {
					ids = append(ids, id)
				}
			}
			rows.Close()
			for _, id := range ids {
				_ = social.Notify(ctx, tx, id, "family_jailed", map[string]any{"who": user.Username})
			}
		}
	}
	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	s.onGameEvent(ctx, user.ID, "job_done")
	if res.Outcome == "SUCCESS" {
		s.addEventPoints(ctx, user.ID, EventJobFish, job.Energy)
	}
	res.Energy, res.Heat, res.JailUntil = c.Energy, c.Heat, c.JailUntil
	writeJSON(w, http.StatusOK, res)
}

// POST /jail/{username}/bail: pay to get yourself or a family member out.
func (s *Server) handleBail(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	if s.familyLimited(w, user.ID) {
		return
	}
	target, err := s.store.GetUserByUsername(ctx, chi.URLParam(r, "username"))
	if err != nil {
		writeError(w, http.StatusNotFound, CodeNotFound, "no such player")
		return
	}
	if target.ID != user.ID {
		var same bool
		_ = s.store.Pool().QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM family_members a JOIN family_members b ON b.family_id = a.family_id
			WHERE a.user_id = $1 AND b.user_id = $2)`, user.ID, target.ID).Scan(&same)
		if !same {
			writeError(w, http.StatusForbidden, CodeNotAllowed, "only you or your family can pay bail")
			return
		}
	}
	now := time.Now()
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	c, err := lockCrime(ctx, tx, target.ID, now)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	fish := bailFish(c.JailUntil, now)
	if fish == 0 {
		writeError(w, http.StatusConflict, CodeNotInJail, "not in jail")
		return
	}
	if err := s.hideout.TakeGoods(ctx, tx, user.ID, map[string]int64{hideout.Fish: int64(fish)}); err != nil {
		if errors.Is(err, hideout.ErrInsufficientStock) {
			writeError(w, http.StatusConflict, CodeInsufficientStock, "not enough fish")
			return
		}
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	c.JailUntil = nil
	if err := saveCrime(ctx, tx, target.ID, c); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if _, err := tx.Exec(ctx, `INSERT INTO bails (user_id, payer_id, fish) VALUES ($1, $2, $3)`, target.ID, user.ID, fish); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if target.ID != user.ID {
		_ = social.Notify(ctx, tx, target.ID, "bailed", map[string]any{"from": user.Username, "fish": fish})
	}
	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"fish": fish})
}

// crimeTodo: full energy waiting, or a family member to bail out.
func (s *Server) crimeTodo(ctx context.Context, userID string) []todoItem {
	var out []todoItem
	c := s.readCrime(ctx, userID)
	if c.JailUntil == nil && c.Energy >= crimeMaxEnergy {
		out = append(out, todoItem{Key: todoJobs, Href: "/jobs", Count: c.Energy, rank: 50})
	}
	var n int
	_ = s.store.Pool().QueryRow(ctx, `SELECT count(*) FROM family_members me
		JOIN family_members fm ON fm.family_id = me.family_id AND fm.user_id <> me.user_id
		JOIN player_crime pc ON pc.user_id = fm.user_id AND pc.jail_until > now()
		WHERE me.user_id = $1`, userID).Scan(&n)
	if n > 0 {
		out = append(out, todoItem{Key: todoBail, Href: "/jobs", Count: n, rank: 35})
	}
	return out
}

func (s *Server) mountCrimeRoutes(r chi.Router) {
	r.Group(func(r chi.Router) {
		r.Use(s.requireAuth)
		r.Get("/jobs", s.handleJobs)
		r.Post("/jobs/{key}", s.handleDoJob)
		r.Post("/jail/{username}/bail", s.handleBail)
	})
}
