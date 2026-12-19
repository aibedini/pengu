package hideout

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// Raid and scouting balance. Raids move hideout goods only, never coins.
const (
	RaidMinHQ         = 3                // both sides need headquarters 3+ (new families are safe)
	RaidHQBelow       = 3                // a target may be at most this many HQ levels below the attacker
	RaidCooldown      = 30 * time.Minute // between two raids from one hideout
	RaidShield        = 3 * time.Hour    // a raided hideout cannot be raided again for this long
	AttackPerMuscle   = 10
	DefensePerMuscle  = 12
	DefensePerHQ      = 10
	CarryPerMuscle    = 25  // goods one muscle carries home
	ProtectedBase     = 300 // goods per kind no raid can take
	ProtectedPerStash = 300 // extra protected goods per stash house level
	ScoutFish         = 20  // fish a scouting trip costs

	raidWinnerLossPct = 10 // muscle the winning side loses
	raidAttackLossPct = 30 // muscle a beaten attacker loses
	raidDefendLossPct = 20 // muscle a beaten defender loses
	targetListLimit   = 20
)

// Errors returned by raids and scouting.
var (
	ErrRaidTarget   = errors.New("hideout: not a valid raid target")
	ErrRaidTeammate = errors.New("hideout: cannot raid your own district")
	ErrRaidHQ       = errors.New("hideout: headquarters too low to raid or be raided")
	ErrRaidShielded = errors.New("hideout: target is under protection")
	ErrRaidCooldown = errors.New("hideout: your crew is still recovering from the last raid")
	ErrNoMuscle     = errors.New("hideout: assign muscle first")
	ErrNoLookouts   = errors.New("hideout: assign lookouts first")
	ErrRaidAllied   = errors.New("hideout: your families have a pact")
)

// RaidCooldownError carries when the next raid is allowed.
type RaidCooldownError struct{ Until time.Time }

func (e RaidCooldownError) Error() string { return ErrRaidCooldown.Error() }
func (e RaidCooldownError) Unwrap() error { return ErrRaidCooldown }

// Protected is how much of each good a hideout keeps safe from raids.
func Protected(levels Levels) int64 {
	return ProtectedBase + ProtectedPerStash*int64(levels[StashHouse]) + int64(bonuses(levels).Protected)
}

// WinChance is the attacker's chance to win, in [0, 1].
func WinChance(attack, defense int) float64 {
	if attack <= 0 {
		return 0
	}
	return float64(attack) / float64(attack+defense)
}

// Loot splits a carry capacity across the goods above the protected
// amount, in proportion to what is exposed. Returns whole units per good.
func Loot(stock Stock, protected, carry int64) Cost {
	exposed := Cost{}
	var total int64
	for _, r := range AllResources {
		if v := stock[r]/Milli - protected; v > 0 {
			exposed[r] = v
			total += v
		}
	}
	out := Cost{}
	if total == 0 || carry <= 0 {
		return out
	}
	if total <= carry {
		return exposed
	}
	for r, v := range exposed {
		if take := v * carry / total; take > 0 {
			out[r] = take
		}
	}
	return out
}

func pctOf(n, pct int) int { return n * pct / 100 }

// Target is a rival hideout a family could scout or raid.
type Target struct {
	HideoutID    string `json:"hideoutId"`
	Name         string `json:"name"`
	Owner        string `json:"owner"`
	DistrictID   int    `json:"districtId"`
	DistrictName string `json:"districtName"`
	Headquarters int    `json:"headquarters"`
}

// RaidStatus is what the raid screen shows about the player's own side.
type RaidStatus struct {
	Headquarters int            `json:"headquarters"`
	Muscle       int            `json:"muscle"`
	Lookouts     int            `json:"lookouts"`
	Units        map[string]int `json:"units"`
	Carry        int64          `json:"carry"`
	AttackPower  int            `json:"attackPower"`
	DefensePower int            `json:"defensePower"`
	Protected    int64          `json:"protected"`
	NextRaidAt   *time.Time     `json:"nextRaidAt"`
	ShieldUntil  *time.Time     `json:"shieldUntil"`
	CanRaid      bool           `json:"canRaid"`
	MinHQ        int            `json:"minHeadquarters"`
	ScoutFish    int64          `json:"scoutFish"`
	Missions     []SpyMission   `json:"missions"`
	RadioRoom    int            `json:"radioRoom"`
	Targets      []Target       `json:"targets"`
	Raids        []RaidLog      `json:"raids"`
	ScoutReports []Scout        `json:"scoutReports"`
}

// RaidLog is one raid as one side sees it.
type RaidLog struct {
	ID           string           `json:"id"`
	Role         string           `json:"role"` // attacker | defender
	Opponent     string           `json:"opponent"`
	HideoutName  string           `json:"hideoutName"`
	Won          bool             `json:"won"` // from this player's side
	AttackPower  int              `json:"attackPower"`
	DefensePower int              `json:"defensePower"`
	Loot         map[string]int64 `json:"loot"`
	MuscleLost   int              `json:"muscleLost"`
	CreatedAt    time.Time        `json:"createdAt"`
}

// Scout is a scouting report.
type Scout struct {
	ID        string       `json:"id"`
	HideoutID string       `json:"hideoutId"`
	Mission   string       `json:"mission"`
	Success   bool         `json:"success"`
	Report    *ScoutReport `json:"report"`
	CreatedAt time.Time    `json:"createdAt"`
}

// ScoutReport is what a lookout saw.
type ScoutReport struct {
	Name         string           `json:"name"`
	Owner        string           `json:"owner"`
	DistrictName string           `json:"districtName"`
	Headquarters int              `json:"headquarters"`
	Goods        map[string]int64 `json:"goods"`
	Protected    int64            `json:"protected"`
	Muscle       int              `json:"muscle"`
	Lookouts     int              `json:"lookouts"`
	Units        map[string]int   `json:"units"`
	DefensePower int              `json:"defensePower"`
	ShieldUntil  *time.Time       `json:"shieldUntil"`
	// Deep missions only.
	Buildings map[string]int `json:"buildings,omitempty"`
	Research  []string       `json:"research,omitempty"`
	// Sabotage only: until when their defence is cut.
	SabotagedUntil *time.Time `json:"sabotagedUntil,omitempty"`
}

// RaidResult is the outcome of a raid, from the attacker's side.
type RaidResult struct {
	Won          bool             `json:"won"`
	Chance       float64          `json:"chance"`
	AttackPower  int              `json:"attackPower"`
	DefensePower int              `json:"defensePower"`
	Loot         map[string]int64 `json:"loot"`
	MuscleLost   int              `json:"muscleLost"`
	DefenderLost int              `json:"defenderLost"`
	// Heat the raid added (fewer with lawyers); filled by the API layer.
	LawyerCutPct int `json:"lawyerCutPct"`
}

func unitCounts(c Crew) map[string]int {
	out := map[string]int{}
	for _, u := range Units {
		out[u.Job] = c.Job(u.Job)
	}
	return out
}

func (s *Service) lockHideoutByID(ctx context.Context, tx pgx.Tx, id string) (*hideoutRow, error) {
	c, err := scanHideout(tx.QueryRow(ctx,
		`SELECT `+hideoutColumns+` FROM hideouts h JOIN districts d ON d.id = h.district_id WHERE h.id = $1 FOR UPDATE OF h`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrRaidTarget
	}
	if err != nil {
		return nil, fmt.Errorf("hideout: lock target: %w", err)
	}
	if err := s.loadResearch(ctx, tx, c); err != nil {
		return nil, err
	}
	return c, s.loadBuildings(ctx, tx, c)
}

// lockAgainst locks the player's active hideout and a target hideout in user
// id order (the order trades use too), so concurrent raids, scouting and
// trades between the same two families cannot deadlock.
func (s *Service) lockAgainst(ctx context.Context, tx pgx.Tx, userID, targetID string, now time.Time) (*hideoutRow, *hideoutRow, error) {
	var owner string
	if err := tx.QueryRow(ctx, `SELECT user_id FROM hideouts WHERE id = $1`, targetID).Scan(&owner); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil, ErrRaidTarget
		}
		return nil, nil, fmt.Errorf("hideout: target owner: %w", err)
	}
	if owner == userID {
		return nil, nil, ErrRaidTarget
	}
	var me, them *hideoutRow
	var err error
	if userID < owner {
		if me, err = s.lockHideoutByUser(ctx, tx, userID, now); err == nil {
			them, err = s.lockHideoutByID(ctx, tx, targetID)
		}
	} else {
		if them, err = s.lockHideoutByID(ctx, tx, targetID); err == nil {
			me, err = s.lockHideoutByUser(ctx, tx, userID, now)
		}
	}
	if err != nil {
		return nil, nil, err
	}
	if them.userID != owner {
		return nil, nil, ErrRaidTarget
	}
	for _, h := range []*hideoutRow{me, them} {
		if err := s.syncStock(ctx, tx, h, now); err != nil {
			return nil, nil, err
		}
	}
	return me, them, nil
}

// targetRule checks that them may be scouted or raided from me.
func targetRule(me, them *hideoutRow) error {
	if me.userID == them.userID {
		return ErrRaidTarget
	}
	if me.districtID == them.districtID {
		return ErrRaidTeammate
	}
	ml, tl := me.levels(), them.levels()
	if ml[Headquarters] < RaidMinHQ || tl[Headquarters] < RaidMinHQ {
		return ErrRaidHQ
	}
	if tl[Headquarters] < ml[Headquarters]-RaidHQBelow {
		return ErrRaidHQ
	}
	return nil
}

func scoutReport(them *hideoutRow, owner string) ScoutReport {
	levels := them.levels()
	goods := map[string]int64{}
	for _, r := range AllResources {
		goods[r] = them.stock[r] / Milli
	}
	return ScoutReport{
		Name: them.name, Owner: owner, DistrictName: them.districtName, Headquarters: levels[Headquarters],
		Goods: goods, Protected: Protected(levels), Muscle: them.crew.Muscle, Lookouts: them.crew.Lookouts, Units: unitCounts(them.crew),
		DefensePower: DefensePower(them.crew, levels), ShieldUntil: them.shieldUntil,
	}
}

func username(ctx context.Context, tx pgx.Tx, userID string) (string, error) {
	var name string
	err := tx.QueryRow(ctx, `SELECT username FROM users WHERE id = $1`, userID).Scan(&name)
	return name, err
}

// Scout sends a lookout to a rival hideout. It costs ScoutFish fish. The
// lookout succeeds with chance (L+1)/(L+1+T) where L and T are both sides'
// lookouts; a caught lookout is lost and the target is told.
func (s *Service) Scout(ctx context.Context, userID, targetID, mission string) (Scout, error) {
	m, ok := missionOf(mission)
	if !ok {
		return Scout{}, ErrUnknownMission
	}
	now := s.now()
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Scout{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	me, them, err := s.lockAgainst(ctx, tx, userID, targetID, now)
	if err != nil {
		return Scout{}, err
	}
	if err := targetRule(me, them); err != nil {
		return Scout{}, err
	}
	if allied(ctx, tx, me.userID, them.userID) {
		return Scout{}, ErrRaidAllied
	}
	if me.crew.Lookouts < m.Lookouts {
		return Scout{}, ErrNoLookouts
	}
	if me.levels()[RadioRoom] < m.RadioRoom {
		return Scout{}, ErrNeedsRadioRoom
	}
	cost := Cost{Fish: m.Fish}
	if !CanAfford(me.stock, cost) {
		return Scout{}, ErrInsufficientStock
	}
	me.stock = Pay(me.stock, cost)
	mine, theirs := SpyPower(me.crew, me.levels()), SpyPower(them.crew, them.levels())
	out := Scout{HideoutID: them.id, Mission: m.Key, CreatedAt: now, Success: s.roll() < SpyChance(m, mine, theirs)}
	if out.Success {
		owner, err := username(ctx, tx, them.userID)
		if err != nil {
			return Scout{}, err
		}
		r := scoutReport(them, owner)
		switch m.Key {
		case MissionDeep:
			r.Buildings = map[string]int{}
			for _, b := range them.buildings {
				r.Buildings[b.Key] = b.Level
			}
			r.Research = append([]string{}, them.techs...)
		case MissionSabotage:
			until := now.Add(SabotageFor)
			r.SabotagedUntil = &until
			if _, err := tx.Exec(ctx, `UPDATE hideouts SET sabotaged_until = $2 WHERE id = $1`, them.id, until); err != nil {
				return Scout{}, fmt.Errorf("hideout: sabotage: %w", err)
			}
			if _, err := tx.Exec(ctx,
				`INSERT INTO notifications (user_id, kind, payload) SELECT $1, 'sabotaged', jsonb_build_object('from', u.username, 'until', $3::timestamptz, 'cut', $4::int)
				   FROM users u WHERE u.id = $2`, them.userID, userID, until, SabotageDefenseCut); err != nil {
				return Scout{}, fmt.Errorf("hideout: notify sabotage: %w", err)
			}
		}
		out.Report = &r
	} else {
		lost := min(m.Lost, me.crew.Lookouts)
		me.crew.Lookouts -= lost
		me.crew.Total -= lost
		if err := persistCrew(ctx, tx, me); err != nil {
			return Scout{}, err
		}
		if _, err := tx.Exec(ctx,
			`INSERT INTO notifications (user_id, kind, payload) SELECT $1, 'scout_caught', jsonb_build_object('from', u.username)
			   FROM users u WHERE u.id = $2`, them.userID, userID); err != nil {
			return Scout{}, fmt.Errorf("hideout: notify scout: %w", err)
		}
	}
	if err := s.persistStock(ctx, tx, me); err != nil {
		return Scout{}, err
	}
	report, err := json.Marshal(out.Report)
	if err != nil {
		return Scout{}, err
	}
	if out.Report == nil {
		report = []byte("{}")
	}
	if err := tx.QueryRow(ctx,
		`INSERT INTO scout_reports (user_id, target_hideout, success, report, created_at, mission) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
		userID, them.id, out.Success, report, now, m.Key).Scan(&out.ID); err != nil {
		return Scout{}, fmt.Errorf("hideout: save scout: %w", err)
	}
	return out, tx.Commit(ctx)
}

// Raid sends the active hideout's muscle against a rival hideout. The
// attacker wins with chance attack/(attack+defence). A win carries off up
// to CarryPerMuscle goods per muscle from what lies above the target's
// protected amount. Both sides lose some muscle. Coins are never touched.
func (s *Service) Raid(ctx context.Context, userID, targetID string) (RaidResult, error) {
	now := s.now()
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return RaidResult{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	me, them, err := s.lockAgainst(ctx, tx, userID, targetID, now)
	if err != nil {
		return RaidResult{}, err
	}
	if err := targetRule(me, them); err != nil {
		return RaidResult{}, err
	}
	if allied(ctx, tx, me.userID, them.userID) {
		return RaidResult{}, ErrRaidAllied
	}
	ml := me.levels()
	if AttackPower(me.crew, ml) < 1 {
		return RaidResult{}, ErrNoMuscle
	}
	if me.lastRaidAt != nil && now.Before(me.lastRaidAt.Add(RaidCooldown)) {
		return RaidResult{}, RaidCooldownError{Until: me.lastRaidAt.Add(RaidCooldown)}
	}
	if them.shieldUntil != nil && now.Before(*them.shieldUntil) {
		return RaidResult{}, ErrRaidShielded
	}
	tl := them.levels()
	res := RaidResult{AttackPower: AttackPower(me.crew, ml), DefensePower: DefensePower(them.crew, tl), Loot: map[string]int64{},
		LawyerCutPct: LawyerCutPct(me.crew)}
	var sabotaged *time.Time
	if err := tx.QueryRow(ctx, `SELECT sabotaged_until FROM hideouts WHERE id = $1`, them.id).Scan(&sabotaged); err != nil {
		return RaidResult{}, err
	}
	if sabotaged != nil && now.Before(*sabotaged) {
		res.DefensePower = res.DefensePower * (100 - SabotageDefenseCut) / 100
	}
	res.Chance = WinChance(res.AttackPower, res.DefensePower)
	res.Won = s.roll() < res.Chance
	if res.Won {
		loot := Loot(them.stock, Protected(tl), Carry(me.crew, ml))
		for r, v := range loot {
			them.stock[r] -= v * Milli
			me.stock[r] += v * Milli
			res.Loot[r] = v
		}
		res.MuscleLost = Losses(&me.crew, ml, raidWinnerLossPct)
		res.DefenderLost = Losses(&them.crew, tl, raidDefendLossPct)
	} else {
		res.MuscleLost = Losses(&me.crew, ml, raidAttackLossPct)
		res.DefenderLost = Losses(&them.crew, tl, raidWinnerLossPct)
	}
	shield := now.Add(RaidShield)
	if them.shieldUntil == nil || them.shieldUntil.Before(shield) {
		them.shieldUntil = &shield
	}
	for _, h := range []*hideoutRow{me, them} {
		if err := s.persistStock(ctx, tx, h); err != nil {
			return RaidResult{}, err
		}
		if err := persistCrew(ctx, tx, h); err != nil {
			return RaidResult{}, err
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE hideouts SET last_raid_at = $2 WHERE id = $1`, me.id, now); err != nil {
		return RaidResult{}, fmt.Errorf("hideout: raid time: %w", err)
	}
	if _, err := tx.Exec(ctx, `UPDATE hideouts SET shield_until = $2 WHERE id = $1`, them.id, them.shieldUntil); err != nil {
		return RaidResult{}, fmt.Errorf("hideout: shield: %w", err)
	}
	loot, err := json.Marshal(res.Loot)
	if err != nil {
		return RaidResult{}, err
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO raids (attacker_id, attacker_hideout, defender_id, defender_hideout, attack_power, defense_power,
		   won, loot, attacker_lost, defender_lost, created_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
		userID, me.id, them.userID, them.id, res.AttackPower, res.DefensePower, res.Won, loot,
		res.MuscleLost, res.DefenderLost, now); err != nil {
		return RaidResult{}, fmt.Errorf("hideout: save raid: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO notifications (user_id, kind, payload)
		 SELECT $1, 'raided', jsonb_build_object('from', u.username, 'hideout', $3::text, 'lost', $4::boolean,
		        'loot', $5::jsonb, 'muscleLost', $6::int)
		   FROM users u WHERE u.id = $2`,
		them.userID, userID, them.name, res.Won, loot, res.DefenderLost); err != nil {
		return RaidResult{}, fmt.Errorf("hideout: notify raid: %w", err)
	}
	return res, tx.Commit(ctx)
}

// RaidBoard returns the player's raid status, a list of rival hideouts in
// range, and recent raid and scouting reports.
func (s *Service) RaidBoard(ctx context.Context, userID string) (RaidStatus, error) {
	v, err := s.Get(ctx, userID)
	if err != nil {
		return RaidStatus{}, err
	}
	hq := 0
	for _, b := range v.Buildings {
		if b.Key == Headquarters {
			hq = b.Level
		}
	}
	levels := v.Levels
	st := RaidStatus{
		Headquarters: hq, Muscle: v.Crew.Muscle, Lookouts: v.Crew.Lookouts, Units: unitCounts(v.Crew), Carry: Carry(v.Crew, levels),
		AttackPower: AttackPower(v.Crew, levels), DefensePower: DefensePower(v.Crew, levels),
		Protected: Protected(levels), ShieldUntil: v.ShieldUntil, MinHQ: RaidMinHQ, ScoutFish: ScoutFish,
		Missions: SpyMissions, RadioRoom: levels[RadioRoom],
		Targets: []Target{}, Raids: []RaidLog{}, ScoutReports: []Scout{},
	}
	if v.LastRaidAt != nil {
		next := v.LastRaidAt.Add(RaidCooldown)
		if next.After(v.At) {
			st.NextRaidAt = &next
		}
	}
	st.CanRaid = hq >= RaidMinHQ && st.AttackPower > 0 && st.NextRaidAt == nil
	if hq >= RaidMinHQ {
		rows, err := s.pool.Query(ctx, `
			SELECT h.id, h.name, u.username, d.id, d.name, hb.level
			  FROM hideouts h
			  JOIN users u ON u.id = h.user_id
			  JOIN districts d ON d.id = h.district_id
			  JOIN hideout_buildings hb ON hb.hideout_id = h.id AND hb.building = 'headquarters'
			 WHERE h.user_id <> $1 AND h.district_id <> $2 AND hb.level >= $3 AND hb.level >= $4
			   AND (h.shield_until IS NULL OR h.shield_until <= now())
			   AND NOT EXISTS (SELECT 1 FROM family_pacts p
			         JOIN family_members fa ON fa.user_id = $1 JOIN family_members fb ON fb.user_id = h.user_id
			        WHERE p.status = 'ACTIVE' AND ((p.from_family = fa.family_id AND p.to_family = fb.family_id)
			           OR (p.from_family = fb.family_id AND p.to_family = fa.family_id)))
			 ORDER BY abs(hb.level - $5), h.id
			 LIMIT $6`, userID, v.DistrictID, RaidMinHQ, hq-RaidHQBelow, hq, targetListLimit)
		if err != nil {
			return RaidStatus{}, fmt.Errorf("hideout: raid targets: %w", err)
		}
		for rows.Next() {
			var t Target
			if err := rows.Scan(&t.HideoutID, &t.Name, &t.Owner, &t.DistrictID, &t.DistrictName, &t.Headquarters); err != nil {
				rows.Close()
				return RaidStatus{}, err
			}
			st.Targets = append(st.Targets, t)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return RaidStatus{}, err
		}
	}
	rows, err := s.pool.Query(ctx, `
		SELECT r.id, (r.attacker_id = $1), CASE WHEN r.attacker_id = $1 THEN du.username ELSE au.username END,
		       dh.name, r.won, r.attack_power, r.defense_power, r.loot,
		       CASE WHEN r.attacker_id = $1 THEN r.attacker_lost ELSE r.defender_lost END, r.created_at
		  FROM raids r
		  JOIN users au ON au.id = r.attacker_id
		  JOIN users du ON du.id = r.defender_id
		  JOIN hideouts dh ON dh.id = r.defender_hideout
		 WHERE r.attacker_id = $1 OR r.defender_id = $1
		 ORDER BY r.created_at DESC LIMIT 20`, userID)
	if err != nil {
		return RaidStatus{}, fmt.Errorf("hideout: raid log: %w", err)
	}
	for rows.Next() {
		var l RaidLog
		var attacker, won bool
		var loot []byte
		if err := rows.Scan(&l.ID, &attacker, &l.Opponent, &l.HideoutName, &won, &l.AttackPower, &l.DefensePower,
			&loot, &l.MuscleLost, &l.CreatedAt); err != nil {
			rows.Close()
			return RaidStatus{}, err
		}
		l.Role, l.Won = "defender", !won
		if attacker {
			l.Role, l.Won = "attacker", won
		}
		if err := json.Unmarshal(loot, &l.Loot); err != nil {
			rows.Close()
			return RaidStatus{}, err
		}
		st.Raids = append(st.Raids, l)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return RaidStatus{}, err
	}
	rows, err = s.pool.Query(ctx, `SELECT id, target_hideout, success, report, created_at, mission FROM scout_reports
		WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10`, userID)
	if err != nil {
		return RaidStatus{}, fmt.Errorf("hideout: scout log: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var sc Scout
		var report []byte
		if err := rows.Scan(&sc.ID, &sc.HideoutID, &sc.Success, &report, &sc.CreatedAt, &sc.Mission); err != nil {
			return RaidStatus{}, err
		}
		if sc.Success {
			var r ScoutReport
			if err := json.Unmarshal(report, &r); err != nil {
				return RaidStatus{}, err
			}
			sc.Report = &r
		}
		st.ScoutReports = append(st.ScoutReports, sc)
	}
	return st, rows.Err()
}

// allied reports whether two players' families have an active pact.
func allied(ctx context.Context, tx pgx.Tx, a, b string) bool {
	var ok bool
	_ = tx.QueryRow(ctx, `SELECT EXISTS (
		SELECT 1 FROM family_pacts p
		  JOIN family_members fa ON fa.user_id = $1
		  JOIN family_members fb ON fb.user_id = $2
		 WHERE p.status = 'ACTIVE'
		   AND ((p.from_family = fa.family_id AND p.to_family = fb.family_id)
		     OR (p.from_family = fb.family_id AND p.to_family = fa.family_id)))`, a, b).Scan(&ok)
	return ok
}
