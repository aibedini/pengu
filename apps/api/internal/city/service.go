package city

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// EventBuildComplete is the scheduled_events kind for a finished build.
const EventBuildComplete = "build_complete"

// Errors returned by Upgrade; handlers map them to 4xx responses.
var (
	ErrInvalidSlot       = errors.New("city: invalid slot")
	ErrUnknownBuilding   = errors.New("city: unknown building")
	ErrSlotMismatch      = errors.New("city: slot holds a different building")
	ErrAlreadyBuilt      = errors.New("city: building already exists in another slot")
	ErrQueueBusy         = errors.New("city: a construction is already in progress")
	ErrMaxLevel          = errors.New("city: building is at max level")
	ErrTownHallTooLow    = errors.New("city: town hall level too low")
	ErrInsufficientStock = errors.New("city: not enough resources")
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

// View is a city as the player sees it at time At.
type View struct {
	ID         string
	Name       string
	IslandID   int
	IslandName string
	Luxury     string
	At         time.Time
	Stock      Stock // milli-units, accrued to At
	PerHour    map[string]int64
	Cap        int64 // whole units per resource
	Buildings  []Building
	Queue      *QueueItem
}

// Service runs city operations against Postgres.
type Service struct {
	pool *pgxpool.Pool
	now  func() time.Time
}

// New creates a Service.
func New(pool *pgxpool.Pool) *Service { return &Service{pool: pool, now: time.Now} }

// WithClock returns a copy using now as its clock (tests).
func (s *Service) WithClock(now func() time.Time) *Service {
	return &Service{pool: s.pool, now: now}
}

type cityRow struct {
	id          string
	name        string
	islandID    int
	islandName  string
	luxury      string
	stock       Stock
	resourcesAt time.Time
	buildings   []Building
}

func (c *cityRow) levels() Levels {
	l := Levels{}
	for _, b := range c.buildings {
		l[b.Key] = b.Level
	}
	return l
}

const cityColumns = `c.id, c.name, c.island_id, i.name, i.luxury,
	c.ice_milli, c.fish_milli, c.stone_milli, c.crystal_milli, c.salt_milli, c.resources_at`

func scanCity(row pgx.Row) (*cityRow, error) {
	c := &cityRow{stock: Stock{}}
	var ice, fish, stone, crystal, salt int64
	if err := row.Scan(&c.id, &c.name, &c.islandID, &c.islandName, &c.luxury,
		&ice, &fish, &stone, &crystal, &salt, &c.resourcesAt); err != nil {
		return nil, err
	}
	c.stock[Ice], c.stock[Fish], c.stock[Stone], c.stock[Crystal], c.stock[Salt] = ice, fish, stone, crystal, salt
	return c, nil
}

func (s *Service) loadBuildings(ctx context.Context, tx pgx.Tx, c *cityRow) error {
	rows, err := tx.Query(ctx, `SELECT slot, building, level FROM city_buildings WHERE city_id = $1 ORDER BY slot`, c.id)
	if err != nil {
		return fmt.Errorf("city: load buildings: %w", err)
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

// lockCityByUser locks the player's city row, creating the city first if the
// player has none. Concurrent first requests converge on one city.
func (s *Service) lockCityByUser(ctx context.Context, tx pgx.Tx, userID string, now time.Time) (*cityRow, error) {
	q := `SELECT ` + cityColumns + ` FROM cities c JOIN islands i ON i.id = c.island_id WHERE c.user_id = $1 FOR UPDATE OF c`
	c, err := scanCity(tx.QueryRow(ctx, q, userID))
	if errors.Is(err, pgx.ErrNoRows) {
		if err := s.createCity(ctx, tx, userID, now); err != nil {
			return nil, err
		}
		c, err = scanCity(tx.QueryRow(ctx, q, userID))
	}
	if err != nil {
		return nil, fmt.Errorf("city: lock city: %w", err)
	}
	return c, s.loadBuildings(ctx, tx, c)
}

func (s *Service) createCity(ctx context.Context, tx pgx.Tx, userID string, now time.Time) error {
	// Least-populated island first, ties by id: spreads players evenly.
	var islandID int
	if err := tx.QueryRow(ctx,
		`SELECT i.id FROM islands i LEFT JOIN cities c ON c.island_id = i.id
		 GROUP BY i.id ORDER BY count(c.id), i.id LIMIT 1`).Scan(&islandID); err != nil {
		return fmt.Errorf("city: pick island: %w", err)
	}
	var cityID string
	err := tx.QueryRow(ctx,
		`INSERT INTO cities (user_id, island_id, name, ice_milli, resources_at)
		 VALUES ($1, $2, 'New Colony', $3, $4)
		 ON CONFLICT (user_id) DO NOTHING RETURNING id`,
		userID, islandID, int64(StartingIce)*Milli, now).Scan(&cityID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil // created concurrently; the caller re-reads it
	}
	if err != nil {
		return fmt.Errorf("city: create: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO city_buildings (city_id, slot, building, level) VALUES ($1, $2, $3, 1)`,
		cityID, TownHallSlot, TownHall); err != nil {
		return fmt.Errorf("city: create town hall: %w", err)
	}
	return nil
}

// completeDue finishes a construction whose time has come (at most one is
// active). Resources are accrued up to the finish instant at the old rates
// before the level changes, so a finished quarry only produces more from
// the moment it finished. Idempotent: only BUILDING rows transition.
func (s *Service) completeDue(ctx context.Context, tx pgx.Tx, c *cityRow, until, now time.Time) (bool, error) {
	var q QueueItem
	err := tx.QueryRow(ctx,
		`SELECT id, slot, building, target_level, finishes_at FROM build_queue
		 WHERE city_id = $1 AND status = 'BUILDING' AND finishes_at <= $2`,
		c.id, until).Scan(&q.ID, &q.Slot, &q.Building, &q.TargetLevel, &q.FinishesAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("city: due build: %w", err)
	}
	levels := c.levels()
	c.stock = Accrue(c.stock, ProductionPerHour(levels, c.luxury), StorageCap(levels)*Milli, c.resourcesAt, q.FinishesAt)
	if q.FinishesAt.After(c.resourcesAt) {
		c.resourcesAt = q.FinishesAt
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO city_buildings (city_id, slot, building, level) VALUES ($1, $2, $3, $4)
		 ON CONFLICT (city_id, slot) DO UPDATE SET level = EXCLUDED.level
		 WHERE city_buildings.building = EXCLUDED.building`,
		c.id, q.Slot, q.Building, q.TargetLevel); err != nil {
		return false, fmt.Errorf("city: apply level: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`UPDATE build_queue SET status = 'DONE', completed_at = finishes_at WHERE id = $1 AND status = 'BUILDING'`,
		q.ID); err != nil {
		return false, fmt.Errorf("city: close build: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`UPDATE scheduled_events SET status = 'DONE', processed_at = $3
		 WHERE kind = $1 AND ref_id = $2 AND status = 'PENDING'`,
		EventBuildComplete, q.ID, now); err != nil {
		return false, fmt.Errorf("city: close event: %w", err)
	}
	return true, s.loadBuildings(ctx, tx, c)
}

func (s *Service) persistStock(ctx context.Context, tx pgx.Tx, c *cityRow) error {
	_, err := tx.Exec(ctx,
		`UPDATE cities SET ice_milli = $2, fish_milli = $3, stone_milli = $4, crystal_milli = $5,
		 salt_milli = $6, resources_at = $7 WHERE id = $1`,
		c.id, c.stock[Ice], c.stock[Fish], c.stock[Stone], c.stock[Crystal], c.stock[Salt], c.resourcesAt)
	if err != nil {
		return fmt.Errorf("city: persist stock: %w", err)
	}
	return nil
}

func (s *Service) activeQueue(ctx context.Context, tx pgx.Tx, cityID string) (*QueueItem, error) {
	var q QueueItem
	var cost []byte
	err := tx.QueryRow(ctx,
		`SELECT id, slot, building, target_level, cost, started_at, finishes_at
		 FROM build_queue WHERE city_id = $1 AND status = 'BUILDING'`, cityID).
		Scan(&q.ID, &q.Slot, &q.Building, &q.TargetLevel, &cost, &q.StartedAt, &q.FinishesAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("city: active queue: %w", err)
	}
	if err := json.Unmarshal(cost, &q.Cost); err != nil {
		return nil, fmt.Errorf("city: decode cost: %w", err)
	}
	return &q, nil
}

func (s *Service) view(ctx context.Context, tx pgx.Tx, c *cityRow, at time.Time) (View, error) {
	levels := c.levels()
	perHour := ProductionPerHour(levels, c.luxury)
	capUnits := StorageCap(levels)
	q, err := s.activeQueue(ctx, tx, c.id)
	if err != nil {
		return View{}, err
	}
	return View{
		ID: c.id, Name: c.name, IslandID: c.islandID, IslandName: c.islandName, Luxury: c.luxury,
		At:        at,
		Stock:     Accrue(c.stock, perHour, capUnits*Milli, c.resourcesAt, at),
		PerHour:   perHour,
		Cap:       capUnits,
		Buildings: c.buildings,
		Queue:     q,
	}, nil
}

// Get returns the player's city, creating it on first visit and finishing
// any construction that is due. It writes only when something changed.
func (s *Service) Get(ctx context.Context, userID string) (View, error) {
	now := s.now()
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return View{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	c, err := s.lockCityByUser(ctx, tx, userID, now)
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

	c, err := s.lockCityByUser(ctx, tx, userID, now)
	if err != nil {
		return View{}, err
	}
	if _, err := s.completeDue(ctx, tx, c, now, now); err != nil {
		return View{}, err
	}
	levels := c.levels()
	c.stock = Accrue(c.stock, ProductionPerHour(levels, c.luxury), StorageCap(levels)*Milli, c.resourcesAt, now)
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
	case slot == TownHallSlot:
		building = TownHall
	default:
		if building == TownHall {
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
	if slot == TownHallSlot && building != TownHall {
		return View{}, ErrSlotMismatch
	}
	if target > MaxLevel {
		return View{}, ErrMaxLevel
	}
	if building != TownHall && target > levels[TownHall] {
		return View{}, ErrTownHallTooLow
	}
	cost := UpgradeCost(spec, target, c.luxury)
	if !CanAfford(c.stock, cost) {
		return View{}, ErrInsufficientStock
	}
	c.stock = Pay(c.stock, cost)

	costJSON, err := json.Marshal(cost)
	if err != nil {
		return View{}, err
	}
	finishes := now.Add(UpgradeTime(spec, target))
	var queueID string
	if err := tx.QueryRow(ctx,
		`INSERT INTO build_queue (city_id, slot, building, target_level, cost, started_at, finishes_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
		c.id, slot, building, target, costJSON, now, finishes).Scan(&queueID); err != nil {
		return View{}, fmt.Errorf("city: enqueue: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO scheduled_events (kind, ref_id, city_id, due_at) VALUES ($1, $2, $3, $4)`,
		EventBuildComplete, queueID, c.id, finishes); err != nil {
		return View{}, fmt.Errorf("city: schedule: %w", err)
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

// ProcessDue completes due constructions for up to `limit` cities and
// returns how many it completed. Safe to run from several workers at once:
// a city locked by a player request or another worker is skipped (that
// holder completes it), and completion itself is idempotent.
func (s *Service) ProcessDue(ctx context.Context, limit int) (int, error) {
	now := s.now()
	rows, err := s.pool.Query(ctx,
		`SELECT city_id FROM scheduled_events
		 WHERE status = 'PENDING' AND kind = $1 AND due_at <= $2
		 ORDER BY due_at LIMIT $3`, EventBuildComplete, now, limit)
	if err != nil {
		return 0, fmt.Errorf("city: due events: %w", err)
	}
	var cityIDs []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return 0, err
		}
		cityIDs = append(cityIDs, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}

	done := 0
	for _, id := range cityIDs {
		ok, err := s.processCity(ctx, id, now)
		if err != nil {
			return done, err
		}
		if ok {
			done++
		}
	}
	return done, nil
}

func (s *Service) processCity(ctx context.Context, cityID string, now time.Time) (bool, error) {
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	c, err := scanCity(tx.QueryRow(ctx,
		`SELECT `+cityColumns+` FROM cities c JOIN islands i ON i.id = c.island_id
		 WHERE c.id = $1 FOR UPDATE OF c SKIP LOCKED`, cityID))
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil // busy elsewhere (or deleted): its holder completes it
	}
	if err != nil {
		return false, fmt.Errorf("city: lock for event: %w", err)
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
