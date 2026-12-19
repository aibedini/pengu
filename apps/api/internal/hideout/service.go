package hideout

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/rand/v2"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// EventBuildComplete is the scheduled_events kind for a finished build.
const EventBuildComplete = "build_complete"

// Errors returned by Upgrade; handlers map them to 4xx responses.
var (
	ErrInvalidSlot        = errors.New("hideout: invalid slot")
	ErrUnknownBuilding    = errors.New("hideout: unknown building")
	ErrSlotMismatch       = errors.New("hideout: slot holds a different building")
	ErrAlreadyBuilt       = errors.New("hideout: building already exists in another slot")
	ErrQueueBusy          = errors.New("hideout: a construction is already in progress")
	ErrMaxLevel           = errors.New("hideout: building is at max level")
	ErrHeadquartersTooLow = errors.New("hideout: headquarters level too low")
	ErrInsufficientStock  = errors.New("hideout: not enough resources")
	ErrLocked             = errors.New("hideout: building requirements not met")
)

// Building is one constructed building.
type Building struct {
	Slot  int
	Key   string
	Level int
}

// QueueItem is a construction in progress.
type QueueItem struct {
	ID          string
	Slot        int
	Building    string
	TargetLevel int
	Cost        Cost
	StartedAt   time.Time
	FinishesAt  time.Time
}

// View is a hideout as the player sees it at time At.
type View struct {
	ID           string
	Name         string
	IsHome       bool
	DistrictID   int
	DistrictName string
	Racket       string
	At           time.Time
	Stock        Stock // milli-units, accrued to At
	PerHour      map[string]int64
	Cap          int64 // whole units per resource
	Buildings    []Building
	Queue        *QueueItem
	Options      []Option
	Techs        []TechOption
	Crew         Crew
	CrewCap      int
	Morale       int
	ShieldUntil  *time.Time
	LastRaidAt   *time.Time
	// Levels holds building levels, researched techs and crew, for the
	// combat formulas (AttackPower, DefensePower, Carry...).
	Levels Levels
}

// Option is one catalog building as this hideout sees it: what the next
// level costs here (after discounts) and what still blocks it.
type Option struct {
	Spec      BuildingSpec
	Level     int // 0 = not built
	Slot      int // -1 = not built
	Next      *NextLevel
	Missing   []Requirement // unmet requirements to found it (level 0 only)
	NeedsTech bool          // Spec.Tech is not researched yet (level 0 only)
	NeedsHQ   bool          // next level is above the headquarters level
	// Gain is what the next level adds, measured by the same formulas the
	// hideout runs on: per-hour production by resource, "storage" (per-good
	// cap), "crewCap" and "morale". Only non-zero entries. Effects that are
	// not a number here (cost and time cuts) are described by Spec.Effect.
	Gain map[string]int64
}

// NextLevel is the price and duration of the next level of a building.
type NextLevel struct {
	Level   int
	Cost    Cost
	Seconds int64
}

// options lists every catalog building for a hideout in catalog order.
func options(buildings []Building, levels Levels, racket string) []Option {
	slotOf := map[string]int{}
	for _, b := range buildings {
		slotOf[b.Key] = b.Slot
	}
	out := make([]Option, 0, len(Catalog))
	for _, spec := range Catalog {
		o := Option{Spec: spec, Level: levels[spec.Key], Slot: -1}
		if slot, ok := slotOf[spec.Key]; ok {
			o.Slot = slot
		}
		if o.Level < MaxLevel {
			next := o.Level + 1
			o.Next = &NextLevel{Level: next, Cost: ConstructionCost(spec, next, racket, levels),
				Seconds: int64(ConstructionTime(spec, next, levels).Seconds())}
			o.NeedsHQ = spec.Key != Headquarters && next > levels[Headquarters]
			o.Gain = nextLevelGain(levels, racket, spec.Key)
		}
		if o.Level == 0 {
			o.Missing = MissingRequirements(spec, levels)
			o.NeedsTech = spec.Tech != "" && !Researched(levels, spec.Tech)
		}
		out = append(out, o)
	}
	return out
}

// nextLevelGain compares the hideout's numbers now with the same hideout
// after one more level of building key.
func nextLevelGain(levels Levels, racket, key string) map[string]int64 {
	after := make(Levels, len(levels)+1)
	for k, v := range levels {
		after[k] = v
	}
	after[key]++
	gain := map[string]int64{}
	before, next := ProductionPerHour(levels, racket), ProductionPerHour(after, racket)
	for r, v := range next {
		if d := v - before[r]; d != 0 {
			gain[r] = d
		}
	}
	if d := StorageCap(after) - StorageCap(levels); d != 0 {
		gain["storage"] = d
	}
	if d := int64(CrewCap(after) - CrewCap(levels)); d != 0 {
		gain["crewCap"] = d
	}
	if d := int64(Morale(after) - Morale(levels)); d != 0 {
		gain["morale"] = d
	}
	return gain
}

// Service runs hideout operations against Postgres.
type Service struct {
	pool *pgxpool.Pool
	now  func() time.Time
	roll func() float64 // uniform in [0, 1): raid and scouting luck
}

// New creates a Service.
func New(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool, now: time.Now, roll: rand.Float64}
}

// WithClock returns a copy using now as its clock (tests).
func (s *Service) WithClock(now func() time.Time) *Service {
	c := *s
	c.now = now
	return &c
}

// WithRoll returns a copy whose luck comes from roll (tests).
func (s *Service) WithRoll(roll func() float64) *Service {
	c := *s
	c.roll = roll
	return &c
}

type hideoutRow struct {
	id           string
	userID       string
	isHome       bool
	name         string
	districtID   int
	districtName string
	racket       string
	stock        Stock
	resourcesAt  time.Time
	buildings    []Building
	techs        []string
	worksLevel   int
	crew         Crew
	lastRaidAt   *time.Time
	shieldUntil  *time.Time
}

func (c *hideoutRow) levels() Levels {
	l := Levels{}
	for _, b := range c.buildings {
		l[b.Key] = b.Level
	}
	for _, t := range c.techs {
		l[techLevel(t)] = 1
	}
	l[worksLevelKey] = c.worksLevel
	putCrew(l, c.crew)
	return l
}

const hideoutColumns = `h.id, h.user_id, h.is_home, h.name, h.district_id, d.name, d.racket,
	h.fish_milli, h.ice_milli, h.pearls_milli, h.contraband_milli, h.arms_milli, h.knowhow_milli, h.resources_at, d.works_level,
	h.crew_total, h.crew_fishers, h.crew_runners, h.crew_accountants, h.crew_muscle, h.crew_lookouts,
	h.crew_shooters, h.crew_bodyguards, h.crew_drivers, h.crew_lawyers,
	h.last_raid_at, h.shield_until`

func scanHideout(row pgx.Row) (*hideoutRow, error) {
	c := &hideoutRow{stock: Stock{}}
	var fish, ice, pearls, contraband, arms, knowhow int64
	if err := row.Scan(&c.id, &c.userID, &c.isHome, &c.name, &c.districtID, &c.districtName, &c.racket,
		&fish, &ice, &pearls, &contraband, &arms, &knowhow, &c.resourcesAt, &c.worksLevel,
		&c.crew.Total, &c.crew.Fishers, &c.crew.Runners, &c.crew.Accountants, &c.crew.Muscle, &c.crew.Lookouts,
		&c.crew.Shooters, &c.crew.Bodyguards, &c.crew.Drivers, &c.crew.Lawyers,
		&c.lastRaidAt, &c.shieldUntil); err != nil {
		return nil, err
	}
	c.stock[Fish], c.stock[Ice], c.stock[Pearls], c.stock[Contraband], c.stock[Arms] = fish, ice, pearls, contraband, arms
	c.stock[Knowhow] = knowhow
	return c, nil
}

func (s *Service) loadBuildings(ctx context.Context, tx pgx.Tx, c *hideoutRow) error {
	rows, err := tx.Query(ctx, `SELECT slot, building, level FROM hideout_buildings WHERE hideout_id = $1 ORDER BY slot`, c.id)
	if err != nil {
		return fmt.Errorf("hideout: load buildings: %w", err)
	}
	defer rows.Close()
	c.buildings = nil
	for rows.Next() {
		var b Building
		if err := rows.Scan(&b.Slot, &b.Key, &b.Level); err != nil {
			return err
		}
		c.buildings = append(c.buildings, b)
	}
	return rows.Err()
}

// lockHideoutByUser locks the player's hideout row, creating it first if the
// player has none. Concurrent first requests converge on one hideout.
func (s *Service) lockHideoutByUser(ctx context.Context, tx pgx.Tx, userID string, now time.Time) (*hideoutRow, error) {
	// The active hideout is the one selected last; the home wins ties.
	q := `SELECT ` + hideoutColumns + ` FROM hideouts h JOIN districts d ON d.id = h.district_id
	      WHERE h.user_id = $1 ORDER BY h.selected_at DESC, h.is_home DESC LIMIT 1 FOR UPDATE OF h`
	c, err := scanHideout(tx.QueryRow(ctx, q, userID))
	if errors.Is(err, pgx.ErrNoRows) {
		if err := s.createHideout(ctx, tx, userID, now); err != nil {
			return nil, err
		}
		c, err = scanHideout(tx.QueryRow(ctx, q, userID))
	}
	if err != nil {
		return nil, fmt.Errorf("hideout: lock hideout: %w", err)
	}
	if err := s.loadResearch(ctx, tx, c); err != nil {
		return nil, err
	}
	return c, s.loadBuildings(ctx, tx, c)
}

// lockHome locks the player's home hideout (their turf team), creating it
// first if needed.
func (s *Service) lockHome(ctx context.Context, tx pgx.Tx, userID string, now time.Time) (*hideoutRow, error) {
	c, err := scanHideout(tx.QueryRow(ctx, `SELECT `+hideoutColumns+` FROM hideouts h JOIN districts d ON d.id = h.district_id
	      WHERE h.user_id = $1 AND h.is_home FOR UPDATE OF h`, userID))
	if errors.Is(err, pgx.ErrNoRows) {
		return s.lockHideoutByUser(ctx, tx, userID, now)
	}
	if err != nil {
		return nil, fmt.Errorf("hideout: lock home: %w", err)
	}
	if err := s.loadResearch(ctx, tx, c); err != nil {
		return nil, err
	}
	return c, s.loadBuildings(ctx, tx, c)
}

func (s *Service) createHideout(ctx context.Context, tx pgx.Tx, userID string, now time.Time) error {
	// Least-crowded district first, ties by id: spreads families evenly.
	var districtID int
	if err := tx.QueryRow(ctx,
		`SELECT d.id FROM districts d LEFT JOIN hideouts h ON h.district_id = d.id AND h.is_home
		 GROUP BY d.id ORDER BY count(h.id), d.id LIMIT 1`).Scan(&districtID); err != nil {
		return fmt.Errorf("hideout: pick district: %w", err)
	}
	var hideoutID string
	err := tx.QueryRow(ctx,
		`INSERT INTO hideouts (user_id, district_id, name, fish_milli, resources_at)
		 VALUES ($1, $2, 'Safehouse', $3, $4)
		 ON CONFLICT (user_id) WHERE is_home DO NOTHING RETURNING id`,
		userID, districtID, int64(StartingFish)*Milli, now).Scan(&hideoutID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil // created concurrently; the caller re-reads it
	}
	if err != nil {
		return fmt.Errorf("hideout: create: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO hideout_buildings (hideout_id, slot, building, level) VALUES ($1, $2, $3, 1)`,
		hideoutID, HeadquartersSlot, Headquarters); err != nil {
		return fmt.Errorf("hideout: create headquarters: %w", err)
	}
	return nil
}

// completeDue finishes a construction whose time has come (at most one is
// active). Resources are accrued up to the finish instant at the old rates
// before the level changes, so a finished fish market only produces more from
// the moment it finished. Idempotent: only BUILDING rows transition.
func (s *Service) completeDue(ctx context.Context, tx pgx.Tx, c *hideoutRow, until, now time.Time) (bool, error) {
	var q QueueItem
	err := tx.QueryRow(ctx,
		`SELECT id, slot, building, target_level, finishes_at FROM build_queue
		 WHERE hideout_id = $1 AND status = 'BUILDING' AND finishes_at <= $2`,
		c.id, until).Scan(&q.ID, &q.Slot, &q.Building, &q.TargetLevel, &q.FinishesAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("hideout: due build: %w", err)
	}
	levels := c.levels()
	c.stock = Accrue(c.stock, ProductionPerHour(levels, c.racket), StorageCap(levels)*Milli, c.resourcesAt, q.FinishesAt)
	if q.FinishesAt.After(c.resourcesAt) {
		c.resourcesAt = q.FinishesAt
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO hideout_buildings (hideout_id, slot, building, level) VALUES ($1, $2, $3, $4)
		 ON CONFLICT (hideout_id, slot) DO UPDATE SET level = EXCLUDED.level
		 WHERE hideout_buildings.building = EXCLUDED.building`,
		c.id, q.Slot, q.Building, q.TargetLevel); err != nil {
		return false, fmt.Errorf("hideout: apply level: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`UPDATE build_queue SET status = 'DONE', completed_at = finishes_at WHERE id = $1 AND status = 'BUILDING'`,
		q.ID); err != nil {
		return false, fmt.Errorf("hideout: close build: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`UPDATE scheduled_events SET status = 'DONE', processed_at = $3
		 WHERE kind = $1 AND ref_id = $2 AND status = 'PENDING'`,
		EventBuildComplete, q.ID, now); err != nil {
		return false, fmt.Errorf("hideout: close event: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO notifications (user_id, kind, payload)
		 SELECT user_id, 'build_complete', jsonb_build_object('building', $2::text, 'level', $3::int)
		   FROM hideouts WHERE id = $1`,
		c.id, q.Building, q.TargetLevel); err != nil {
		return false, fmt.Errorf("hideout: notify build: %w", err)
	}
	return true, s.loadBuildings(ctx, tx, c)
}

func (s *Service) persistStock(ctx context.Context, tx pgx.Tx, c *hideoutRow) error {
	_, err := tx.Exec(ctx,
		`UPDATE hideouts SET fish_milli = $2, ice_milli = $3, pearls_milli = $4, contraband_milli = $5,
		 arms_milli = $6, resources_at = $7, knowhow_milli = $8 WHERE id = $1`,
		c.id, c.stock[Fish], c.stock[Ice], c.stock[Pearls], c.stock[Contraband], c.stock[Arms], c.resourcesAt, c.stock[Knowhow])
	if err != nil {
		return fmt.Errorf("hideout: persist stock: %w", err)
	}
	return nil
}

func (s *Service) activeQueue(ctx context.Context, tx pgx.Tx, hideoutID string) (*QueueItem, error) {
	var q QueueItem
	var cost []byte
	err := tx.QueryRow(ctx,
		`SELECT id, slot, building, target_level, cost, started_at, finishes_at
		 FROM build_queue WHERE hideout_id = $1 AND status = 'BUILDING'`, hideoutID).
		Scan(&q.ID, &q.Slot, &q.Building, &q.TargetLevel, &cost, &q.StartedAt, &q.FinishesAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("hideout: active queue: %w", err)
	}
	if err := json.Unmarshal(cost, &q.Cost); err != nil {
		return nil, fmt.Errorf("hideout: decode cost: %w", err)
	}
	return &q, nil
}

func (s *Service) view(ctx context.Context, tx pgx.Tx, c *hideoutRow, at time.Time) (View, error) {
	levels := c.levels()
	perHour := ProductionPerHour(levels, c.racket)
	capUnits := StorageCap(levels)
	q, err := s.activeQueue(ctx, tx, c.id)
	if err != nil {
		return View{}, err
	}
	return View{
		ID: c.id, Name: c.name, IsHome: c.isHome, DistrictID: c.districtID, DistrictName: c.districtName, Racket: c.racket,
		At:          at,
		Levels:      levels,
		Stock:       Accrue(c.stock, perHour, capUnits*Milli, c.resourcesAt, at),
		PerHour:     perHour,
		Cap:         capUnits,
		Buildings:   c.buildings,
		Queue:       q,
		Options:     options(c.buildings, levels, c.racket),
		Techs:       techOptions(levels),
		Crew:        c.crew,
		CrewCap:     CrewCap(levels),
		Morale:      Morale(levels),
		ShieldUntil: c.shieldUntil,
		LastRaidAt:  c.lastRaidAt,
	}, nil
}

// Get returns the player's hideout, creating it on first visit and finishing
// any construction that is due. It writes only when something changed.
func (s *Service) Get(ctx context.Context, userID string) (View, error) {
	now := s.now()
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return View{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	c, err := s.lockHideoutByUser(ctx, tx, userID, now)
	if err != nil {
		return View{}, err
	}
	changed, err := s.completeDue(ctx, tx, c, now, now)
	if err != nil {
		return View{}, err
	}
	if changed {
		if err := s.persistStock(ctx, tx, c); err != nil {
			return View{}, err
		}
	}
	v, err := s.view(ctx, tx, c, now)
	if err != nil {
		return View{}, err
	}
	return v, tx.Commit(ctx)
}

// Upgrade starts building `building` in `slot`, or upgrading what is there.
// building may be empty when the slot is already occupied.
func (s *Service) Upgrade(ctx context.Context, userID string, slot int, building string) (View, error) {
	if slot < 0 || slot >= MaxSlot {
		return View{}, ErrInvalidSlot
	}
	now := s.now()
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return View{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	c, err := s.lockHideoutByUser(ctx, tx, userID, now)
	if err != nil {
		return View{}, err
	}
	if _, err := s.completeDue(ctx, tx, c, now, now); err != nil {
		return View{}, err
	}
	levels := c.levels()
	c.stock = Accrue(c.stock, ProductionPerHour(levels, c.racket), StorageCap(levels)*Milli, c.resourcesAt, now)
	if now.After(c.resourcesAt) {
		c.resourcesAt = now
	}

	if q, err := s.activeQueue(ctx, tx, c.id); err != nil {
		return View{}, err
	} else if q != nil {
		return View{}, ErrQueueBusy
	}

	var current *Building
	for i := range c.buildings {
		if c.buildings[i].Slot == slot {
			current = &c.buildings[i]
		}
	}
	target := 1
	switch {
	case current != nil:
		if building != "" && building != current.Key {
			return View{}, ErrSlotMismatch
		}
		building = current.Key
		target = current.Level + 1
	case slot == HeadquartersSlot:
		building = Headquarters
	default:
		if building == Headquarters {
			return View{}, ErrSlotMismatch
		}
		if _, exists := levels[building]; exists {
			return View{}, ErrAlreadyBuilt
		}
	}
	spec, ok := Spec(building)
	if !ok {
		return View{}, ErrUnknownBuilding
	}
	if slot == HeadquartersSlot && building != Headquarters {
		return View{}, ErrSlotMismatch
	}
	if target > MaxLevel {
		return View{}, ErrMaxLevel
	}
	if building != Headquarters && target > levels[Headquarters] {
		return View{}, ErrHeadquartersTooLow
	}
	if target == 1 && (len(MissingRequirements(spec, levels)) > 0 || (spec.Tech != "" && !Researched(levels, spec.Tech))) {
		return View{}, ErrLocked
	}
	cost := ConstructionCost(spec, target, c.racket, levels)
	if !CanAfford(c.stock, cost) {
		return View{}, ErrInsufficientStock
	}
	c.stock = Pay(c.stock, cost)

	costJSON, err := json.Marshal(cost)
	if err != nil {
		return View{}, err
	}
	finishes := now.Add(ConstructionTime(spec, target, levels))
	var queueID string
	if err := tx.QueryRow(ctx,
		`INSERT INTO build_queue (hideout_id, slot, building, target_level, cost, started_at, finishes_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
		c.id, slot, building, target, costJSON, now, finishes).Scan(&queueID); err != nil {
		return View{}, fmt.Errorf("hideout: enqueue: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO scheduled_events (kind, ref_id, hideout_id, due_at) VALUES ($1, $2, $3, $4)`,
		EventBuildComplete, queueID, c.id, finishes); err != nil {
		return View{}, fmt.Errorf("hideout: schedule: %w", err)
	}
	if err := s.persistStock(ctx, tx, c); err != nil {
		return View{}, err
	}
	v, err := s.view(ctx, tx, c, now)
	if err != nil {
		return View{}, err
	}
	return v, tx.Commit(ctx)
}

// ProcessDue completes due constructions for up to `limit` hideouts and
// returns how many it completed. Safe to run from several workers at once:
// a hideout locked by a player request or another worker is skipped (that
// holder completes it), and completion itself is idempotent.
func (s *Service) ProcessDue(ctx context.Context, limit int) (int, error) {
	now := s.now()
	rows, err := s.pool.Query(ctx,
		`SELECT hideout_id FROM scheduled_events
		 WHERE status = 'PENDING' AND kind = $1 AND due_at <= $2
		 ORDER BY due_at LIMIT $3`, EventBuildComplete, now, limit)
	if err != nil {
		return 0, fmt.Errorf("hideout: due events: %w", err)
	}
	var hideoutIDs []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return 0, err
		}
		hideoutIDs = append(hideoutIDs, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}

	done := 0
	for _, id := range hideoutIDs {
		ok, err := s.processHideout(ctx, id, now)
		if err != nil {
			return done, err
		}
		if ok {
			done++
		}
	}
	return done, nil
}

func (s *Service) processHideout(ctx context.Context, hideoutID string, now time.Time) (bool, error) {
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	c, err := scanHideout(tx.QueryRow(ctx,
		`SELECT `+hideoutColumns+` FROM hideouts h JOIN districts d ON d.id = h.district_id
		 WHERE h.id = $1 FOR UPDATE OF h SKIP LOCKED`, hideoutID))
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil // busy elsewhere (or deleted): its holder completes it
	}
	if err != nil {
		return false, fmt.Errorf("hideout: lock for event: %w", err)
	}
	if err := s.loadResearch(ctx, tx, c); err != nil {
		return false, err
	}
	if err := s.loadBuildings(ctx, tx, c); err != nil {
		return false, err
	}
	changed, err := s.completeDue(ctx, tx, c, now, now)
	if err != nil || !changed {
		return false, err
	}
	if err := s.persistStock(ctx, tx, c); err != nil {
		return false, err
	}
	return true, tx.Commit(ctx)
}

// ErrNoBuild: there is no running build to speed up.
var ErrNoBuild = errors.New("hideout: no running build")

// SpeedUp cuts a running build's remaining time by cut, inside the
// caller's transaction (family help, paid speed-ups). The build never ends
// before now; when the cut reaches now, the worker or the next request
// completes it. It returns the new finish time.
func (s *Service) SpeedUp(ctx context.Context, tx pgx.Tx, queueID string, cut time.Duration) (time.Time, error) {
	var finishes time.Time
	err := tx.QueryRow(ctx,
		`UPDATE build_queue
		    SET finishes_at = GREATEST(finishes_at - make_interval(secs => $2), now(), started_at + interval '1 millisecond')
		  WHERE id = $1 AND status = 'BUILDING'
		  RETURNING finishes_at`, queueID, cut.Seconds()).Scan(&finishes)
	if errors.Is(err, pgx.ErrNoRows) {
		return time.Time{}, ErrNoBuild
	}
	if err != nil {
		return time.Time{}, fmt.Errorf("hideout: speed up: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`UPDATE scheduled_events SET due_at = $3 WHERE kind = $1 AND ref_id = $2 AND status = 'PENDING'`,
		EventBuildComplete, queueID, finishes); err != nil {
		return time.Time{}, fmt.Errorf("hideout: speed up event: %w", err)
	}
	return finishes, nil
}
