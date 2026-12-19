package httpapi

import (
	"context"
	"errors"
	"log"
	"math"
	"math/rand/v2"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"pengu/internal/hideout"
	"pengu/internal/social"
)

// Computer enemies («دشمن کامپیوتری»), for players who would rather not
// rob a real neighbour.
//
// Street gangs: every player climbs their own ladder of 30 gangs. A gang
// fight uses the active hideout's fighters and the raid formulas; a win
// brings loot and opens the next gang, a fight either way costs some crew
// and a 40-minute rest. Coins never move.
//
// District boss: every week each district gets one boss with a lot of
// health. Every player of the district may hit it 3 times a game day; a
// hit uses the crew's attack power (nobody is lost) and pays a little
// fish. When the boss falls, everyone who hit it shares a pot of fish by
// damage; the top three also get XP.

const (
	gangMaxLevel  = 30
	gangRest      = 40 * time.Minute
	gangWinLoss   = 8
	gangLoseLoss  = 25
	bossDayHits   = 3
	bossHitFish   = 30
	bossBaseHP    = 4000
	bossHPPerHead = 1500
)

// Boss names rotate by week; the client words them.
var bossKinds = []string{"walrus_king", "seal_twins", "orca_don", "polar_bear"}

// CodeBossDone: the boss already fell this week. CodeNoHits: no hits left today.
const (
	CodeBossDone = "BOSS_DEFEATED"
	CodeNoHits   = "NO_HITS_LEFT"
	CodeResting  = "CREW_RESTING"
	CodeAllGangs = "ALL_GANGS_BEATEN"
)

func gangDefense(level int) int {
	return int(math.Round(30*math.Pow(1.32, float64(level-1)))) + 10*level
}

// gangLoot is what a gang of this level carries, before the pawn shop.
// The rare good changes with the level so every racket shows up.
func gangLoot(level int, racket string) hideout.Cost {
	c := hideout.Cost{
		hideout.Fish: int64(math.Round(80 + 60*float64(level)*math.Pow(1.08, float64(level-1)))),
		racket:       int64(10 * level),
	}
	rare := []string{hideout.Ice, hideout.Pearls, hideout.Contraband, hideout.Arms}[level%4]
	c[rare] += int64(4 * level)
	return c
}

type gangRow struct {
	Level  int
	NextAt time.Time
	Wins   int
	Fights int
}

func (s *Server) readGang(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, userID string, lock bool) gangRow {
	g := gangRow{Level: 1, NextAt: time.Now().Add(-time.Second)}
	sql := `SELECT level, next_at, wins, fights FROM player_gangs WHERE user_id = $1`
	if lock {
		sql += ` FOR UPDATE`
	}
	_ = q.QueryRow(ctx, sql, userID).Scan(&g.Level, &g.NextAt, &g.Wins, &g.Fights)
	return g
}

// GET /gangs
func (s *Server) handleGangs(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	v, err := s.hideout.Get(ctx, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	g := s.readGang(ctx, s.store.Pool(), user.ID, false)
	attack := hideout.AttackPower(v.Crew, v.Levels)
	out := map[string]any{
		"level": g.Level, "maxLevel": gangMaxLevel, "wins": g.Wins, "fights": g.Fights,
		"attackPower": attack, "carry": hideout.Carry(v.Crew, v.Levels), "lootPct": hideout.LootPct(v.Levels),
		"cleared": g.Level > gangMaxLevel, "restMinutes": int(gangRest / time.Minute),
		"winLossPct": gangWinLoss, "loseLossPct": gangLoseLoss,
	}
	if g.NextAt.After(time.Now()) {
		out["nextAt"] = g.NextAt
	} else {
		out["nextAt"] = nil
	}
	if g.Level <= gangMaxLevel {
		def := gangDefense(g.Level)
		out["defensePower"], out["chance"], out["loot"] = def, hideout.WinChance(attack, def), gangLoot(g.Level, v.Racket)
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, out)
}

// POST /gangs/attack
func (s *Server) handleGangAttack(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	if !s.hideoutActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return
	}
	if s.jailedUntil(ctx, user.ID) != nil {
		writeError(w, http.StatusConflict, CodeJailed, "you are in jail")
		return
	}
	v, err := s.hideout.Get(ctx, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	g := s.readGang(ctx, s.store.Pool(), user.ID, false)
	if g.Level > gangMaxLevel {
		writeError(w, http.StatusConflict, CodeAllGangs, "every gang is beaten")
		return
	}
	if g.NextAt.After(time.Now()) {
		writeJSON(w, http.StatusConflict, map[string]any{"code": CodeResting, "message": "the crew is resting", "until": g.NextAt.UTC()})
		return
	}
	level := g.Level
	var conflict bool
	res, err := s.hideout.FightNPC(ctx, user.ID, gangDefense(level), gangLoot(level, v.Racket), gangWinLoss, gangLoseLoss,
		func(tx pgx.Tx, res *hideout.NPCResult) error {
			if _, err := tx.Exec(ctx, `INSERT INTO player_gangs (user_id) VALUES ($1) ON CONFLICT DO NOTHING`, user.ID); err != nil {
				return err
			}
			cur := s.readGang(ctx, tx, user.ID, true)
			if cur.Level != level || cur.NextAt.After(time.Now()) {
				conflict = true
				return errors.New("gang changed")
			}
			won := 0
			if res.Won {
				won = 1
				if err := s.store.AddXP(ctx, tx, user.ID, 4+level); err != nil {
					return err
				}
			}
			_, err := tx.Exec(ctx, `UPDATE player_gangs SET level = level + $2, wins = wins + $2, fights = fights + 1,
				next_at = now() + $3::interval WHERE user_id = $1`, user.ID, won, gangRest.String())
			return err
		})
	switch {
	case conflict:
		writeError(w, http.StatusConflict, CodeResting, "the crew is resting")
		return
	case errors.Is(err, hideout.ErrNoMuscle):
		writeError(w, http.StatusConflict, CodeNoCrew, "give some crew a fighting job first")
		return
	case err != nil:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if res.Won {
		s.onGameEvent(ctx, user.ID, "gang_won")
	}
	writeJSON(w, http.StatusOK, map[string]any{"result": res, "level": level, "xp": map[bool]int{true: 4 + level, false: 0}[res.Won]})
}

// ---------- the weekly district boss ----------

type bossDTO struct {
	ID         int64      `json:"id"`
	Kind       string     `json:"kind"`
	DistrictID int        `json:"districtId"`
	Week       string     `json:"week"`
	EndsAt     time.Time  `json:"endsAt"`
	MaxHP      int64      `json:"maxHp"`
	HP         int64      `json:"hp"`
	DefeatedAt *time.Time `json:"defeatedAt"`
}

type bossHitterDTO struct {
	Username string `json:"username"`
	Damage   int64  `json:"damage"`
	Hits     int    `json:"hits"`
	Reward   *int64 `json:"reward"`
}

// weekStart is Monday 00:00 of the game week that holds t.
func (s *Server) weekStart(t time.Time) time.Time {
	l := t.In(s.gameTimezone())
	d := time.Date(l.Year(), l.Month(), l.Day(), 0, 0, 0, 0, l.Location())
	off := (int(d.Weekday()) + 6) % 7
	return d.AddDate(0, 0, -off)
}

// homeDistrict is the district of the player's home hideout.
func (s *Server) homeDistrict(ctx context.Context, userID string) (int, error) {
	var d int
	err := s.store.Pool().QueryRow(ctx, `SELECT district_id FROM hideouts WHERE user_id = $1 AND is_home`, userID).Scan(&d)
	return d, err
}

// ensureBoss returns this week's boss of the district, spawning it (and
// telling the district) on first sight.
func (s *Server) ensureBoss(ctx context.Context, districtID int) (bossDTO, error) {
	week := s.weekStart(time.Now())
	b := bossDTO{}
	load := func() error {
		return s.store.Pool().QueryRow(ctx, `SELECT id, boss, district_id, week::text, max_hp, hp, defeated_at
			FROM district_bosses WHERE district_id = $1 AND week = $2`, districtID, week.Format("2006-01-02")).
			Scan(&b.ID, &b.Kind, &b.DistrictID, &b.Week, &b.MaxHP, &b.HP, &b.DefeatedAt)
	}
	err := load()
	if errors.Is(err, pgx.ErrNoRows) {
		var heads int64
		_ = s.store.Pool().QueryRow(ctx, `SELECT count(*) FROM hideouts WHERE district_id = $1 AND is_home`, districtID).Scan(&heads)
		heads = int64(max(5, min(int(heads), 300)))
		_, wk := week.ISOWeek()
		kind := bossKinds[wk%len(bossKinds)]
		hp := bossBaseHP + bossHPPerHead*heads
		tag, err := s.store.Pool().Exec(ctx, `INSERT INTO district_bosses (district_id, week, boss, max_hp, hp) VALUES ($1, $2, $3, $4, $4)
			ON CONFLICT DO NOTHING`, districtID, week.Format("2006-01-02"), kind, hp)
		if err != nil {
			return b, err
		}
		if tag.RowsAffected() == 1 {
			_, _ = s.store.Pool().Exec(ctx, `INSERT INTO notifications (user_id, kind, payload)
				SELECT user_id, 'boss_spawned', jsonb_build_object('boss', $2::text) FROM hideouts WHERE district_id = $1 AND is_home`,
				districtID, kind)
		}
		err = load()
		if err != nil {
			return b, err
		}
	} else if err != nil {
		return b, err
	}
	b.EndsAt = week.AddDate(0, 0, 7)
	return b, nil
}

func (s *Server) bossBoard(ctx context.Context, bossID int64) []bossHitterDTO {
	out := []bossHitterDTO{}
	rows, err := s.store.Pool().Query(ctx, `SELECT u.username::text, h.damage, h.hits, h.reward FROM boss_hits h
		JOIN users u ON u.id = h.user_id WHERE h.boss_id = $1 ORDER BY h.damage DESC LIMIT 20`, bossID)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var x bossHitterDTO
		if rows.Scan(&x.Username, &x.Damage, &x.Hits, &x.Reward) == nil {
			out = append(out, x)
		}
	}
	return out
}

// bossDamage is one hit: the crew's attack power with the radio room
// bonus, at least 50 + 10 × level, give or take 20%.
func bossDamage(attack, bossPct, level int) int64 {
	base := max(attack*(100+bossPct)/100, 50+10*level)
	return int64(base * (80 + rand.IntN(41)) / 100)
}

// GET /boss
func (s *Server) handleBoss(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	d, err := s.homeDistrict(ctx, user.ID)
	if err != nil {
		if _, e := s.hideout.Get(ctx, user.ID); e == nil {
			d, err = s.homeDistrict(ctx, user.ID)
		}
		if err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
	}
	b, err := s.ensureBoss(ctx, d)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	var mine bossHitterDTO
	var day string
	var dayHits int
	_ = s.store.Pool().QueryRow(ctx, `SELECT damage, hits, reward, day::text, day_hits FROM boss_hits WHERE boss_id = $1 AND user_id = $2`,
		b.ID, user.ID).Scan(&mine.Damage, &mine.Hits, &mine.Reward, &day, &dayHits)
	if day != s.gameDay(time.Now()) {
		dayHits = 0
	}
	var attack, pct int
	if v, err := s.hideout.Get(ctx, user.ID); err == nil {
		attack, pct = hideout.AttackPower(v.Crew, v.Levels), hideout.BossPct(v.Levels)
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{
		"boss": b, "board": s.bossBoard(ctx, b.ID), "me": mine,
		"hitsLeft": max(0, bossDayHits-dayHits), "hitsPerDay": bossDayHits, "hitFish": bossHitFish,
		"attackPower": attack, "bossPct": pct, "pot": b.MaxHP / 2,
	})
}

// POST /boss/hit
func (s *Server) handleBossHit(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	if !s.hideoutActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return
	}
	v, err := s.hideout.Get(ctx, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	d, err := s.homeDistrict(ctx, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	b, err := s.ensureBoss(ctx, d)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	dmg := bossDamage(hideout.AttackPower(v.Crew, v.Levels), hideout.BossPct(v.Levels), s.playerLevel(r, user.ID))
	today := s.gameDay(time.Now())

	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	var hp int64
	var defeated *time.Time
	if err := tx.QueryRow(ctx, `SELECT hp, defeated_at FROM district_bosses WHERE id = $1 FOR UPDATE`, b.ID).Scan(&hp, &defeated); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if defeated != nil || hp == 0 {
		writeError(w, http.StatusConflict, CodeBossDone, "the boss already fell this week")
		return
	}
	var dayHits int
	var day string
	err = tx.QueryRow(ctx, `SELECT day::text, day_hits FROM boss_hits WHERE boss_id = $1 AND user_id = $2`, b.ID, user.ID).Scan(&day, &dayHits)
	if err == nil && day == today && dayHits >= bossDayHits {
		writeError(w, http.StatusConflict, CodeNoHits, "no hits left today")
		return
	}
	if dmg > hp {
		dmg = hp
	}
	if _, err := tx.Exec(ctx, `INSERT INTO boss_hits (boss_id, user_id, damage, hits, day, day_hits) VALUES ($1, $2, $3, 1, $4, 1)
		ON CONFLICT (boss_id, user_id) DO UPDATE SET damage = boss_hits.damage + $3, hits = boss_hits.hits + 1,
		  day_hits = CASE WHEN boss_hits.day = $4::date THEN boss_hits.day_hits + 1 ELSE 1 END, day = $4`,
		b.ID, user.ID, dmg, today); err != nil {
		log.Printf("boss hit: %v", err)
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	hp -= dmg
	killed := hp == 0
	if _, err := tx.Exec(ctx, `UPDATE district_bosses SET hp = $2::bigint, defeated_at = CASE WHEN $2 = 0 THEN now() ELSE NULL END WHERE id = $1`, b.ID, hp); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if err := s.hideout.AddGoods(ctx, tx, user.ID, map[string]int64{hideout.Fish: bossHitFish}); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if killed {
		if err := s.payBoss(ctx, tx, b); err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
	}
	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	s.onGameEvent(ctx, user.ID, "boss_hit")
	writeJSON(w, http.StatusOK, map[string]any{"damage": dmg, "hp": hp, "killed": killed, "fish": bossHitFish})
}

// payBoss shares the pot (half the boss's health in fish) by damage, at
// least 100 fish each, and gives the top three 50 XP.
func (s *Server) payBoss(ctx context.Context, tx pgx.Tx, b bossDTO) error {
	type hitter struct {
		id     string
		damage int64
	}
	rows, err := tx.Query(ctx, `SELECT user_id::text, damage FROM boss_hits WHERE boss_id = $1 ORDER BY damage DESC`, b.ID)
	if err != nil {
		return err
	}
	var list []hitter
	var total int64
	for rows.Next() {
		var h hitter
		if rows.Scan(&h.id, &h.damage) == nil {
			list = append(list, h)
			total += h.damage
		}
	}
	rows.Close()
	pot := b.MaxHP / 2
	for i, h := range list {
		fish := int64(100)
		if total > 0 {
			fish += pot * h.damage / total
		}
		if err := s.hideout.AddGoods(ctx, tx, h.id, map[string]int64{hideout.Fish: fish}); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE boss_hits SET reward = $3 WHERE boss_id = $1 AND user_id = $2`, b.ID, h.id, fish); err != nil {
			return err
		}
		if i < 3 {
			if err := s.store.AddXP(ctx, tx, h.id, 50); err != nil {
				return err
			}
		}
		if err := social.Notify(ctx, tx, h.id, "boss_defeated", map[string]any{"boss": b.Kind, "fish": fish, "rank": i + 1}); err != nil {
			return err
		}
	}
	return nil
}

// pveTodo: the next gang is ready, or boss hits are left this week.
func (s *Server) pveTodo(ctx context.Context, userID string) []todoItem {
	var out []todoItem
	g := s.readGang(ctx, s.store.Pool(), userID, false)
	if g.Level <= gangMaxLevel && !g.NextAt.After(time.Now()) {
		var fighters int
		_ = s.store.Pool().QueryRow(ctx, `SELECT COALESCE(max(crew_muscle + crew_shooters + crew_bodyguards + crew_drivers), 0)
			FROM hideouts WHERE user_id = $1`, userID).Scan(&fighters)
		if fighters > 0 {
			out = append(out, todoItem{Key: todoGang, Href: "/play/gangs", Count: g.Level, rank: 55})
		}
	}
	var left int
	_ = s.store.Pool().QueryRow(ctx, `
		SELECT CASE WHEN b.id IS NULL THEN $3 WHEN b.defeated_at IS NOT NULL THEN 0
		            WHEN bh.day IS DISTINCT FROM $2::date THEN $3 ELSE greatest(0, $3 - bh.day_hits) END
		  FROM hideouts h
		  LEFT JOIN district_bosses b ON b.district_id = h.district_id AND b.week = $4::date
		  LEFT JOIN boss_hits bh ON bh.boss_id = b.id AND bh.user_id = h.user_id
		 WHERE h.user_id = $1 AND h.is_home`, userID, s.gameDay(time.Now()), bossDayHits, s.weekStart(time.Now()).Format("2006-01-02")).Scan(&left)
	if left > 0 {
		out = append(out, todoItem{Key: todoBoss, Href: "/play/boss", Count: left, rank: 45})
	}
	return out
}

func (s *Server) mountPveRoutes(r chi.Router) {
	r.Group(func(r chi.Router) {
		r.Use(s.requireAuth)
		r.Get("/gangs", s.handleGangs)
		r.Post("/gangs/attack", s.handleGangAttack)
		r.Get("/boss", s.handleBoss)
		r.Post("/boss/hit", s.handleBossHit)
	})
}
