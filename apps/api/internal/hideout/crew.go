package hideout

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
)

// Crew jobs. Fishers, runners and accountants produce; muscle raids and
// defends; lookouts scout. Unassigned crew is idle and produces nothing.
const (
	JobFishers     = "fishers"
	JobRunners     = "runners"
	JobAccountants = "accountants"
	JobMuscle      = "muscle"
	JobLookouts    = "lookouts"
	JobShooters    = "shooters"   // strong attack, weak defence (armory)
	JobBodyguards  = "bodyguards" // strong defence (bunker)
	JobDrivers     = "drivers"    // carry loot home (garage)
	JobLawyers     = "lawyers"    // cut losses and raid heat (law office)
)

// Jobs is the stable order used in API responses.
var Jobs = []string{JobFishers, JobRunners, JobAccountants, JobMuscle, JobLookouts, JobShooters, JobBodyguards, JobDrivers, JobLawyers}

// Unit is the fighting profile of one crew job.
type Unit struct {
	Job     string `json:"job"`
	Attack  int    `json:"attack"`
	Defense int    `json:"defense"`
	Carry   int    `json:"carry"`
	// Building that houses the job and how many per level (none = unlimited).
	Building string `json:"building,omitempty"`
	PerLevel int    `json:"perLevel,omitempty"`
}

// Units are the fighting jobs. Muscle is the all-rounder; the rest need a
// building and are better at one thing.
var Units = []Unit{
	{Job: JobMuscle, Attack: 10, Defense: 12, Carry: 25},
	{Job: JobShooters, Attack: 22, Defense: 6, Carry: 10, Building: Armory, PerLevel: 5},
	{Job: JobBodyguards, Attack: 2, Defense: 25, Carry: 5, Building: Bunker, PerLevel: 5},
	{Job: JobDrivers, Attack: 3, Defense: 2, Carry: 80, Building: Garage, PerLevel: 5},
	{Job: JobLawyers, Building: LawOffice, PerLevel: 2},
}

// UnitCap is how many penguins a hideout may give a job (-1 = no limit).
func UnitCap(job string, levels Levels) int {
	for _, u := range Units {
		if u.Job == job && u.Building != "" {
			return u.PerLevel * levels[u.Building]
		}
	}
	return -1
}

// Crew balance.
const (
	CrewHireFish   = 25  // fish per penguin hired
	MaxHirePerCall = 500 // largest single hire

	FishPerFisher      = 3 // fish per hour at 100% morale
	GoodPerRunner      = 2 // district good per hour at 100% morale
	KnowhowPerAccount  = 1 // know-how per hour at 100% morale
	MoraleBase         = 80
	MoraleMin          = 20
	MoraleMax          = 150
	crewLevelKeyPrefix = "crew:"
)

// Crew is a hideout's penguins by job.
type Crew struct {
	Total       int
	Fishers     int
	Runners     int
	Accountants int
	Muscle      int
	Lookouts    int
	Shooters    int
	Bodyguards  int
	Drivers     int
	Lawyers     int
}

// Assigned is how many penguins have a job.
func (c Crew) Assigned() int {
	return c.Fishers + c.Runners + c.Accountants + c.Muscle + c.Lookouts + c.Shooters + c.Bodyguards + c.Drivers + c.Lawyers
}

// Fighters is the crew that takes part in raids and gang fights.
func (c Crew) Fighters() int { return c.Muscle + c.Shooters + c.Bodyguards + c.Drivers }

// ptr returns the counter for a job.
func (c *Crew) ptr(key string) *int {
	switch key {
	case JobFishers:
		return &c.Fishers
	case JobRunners:
		return &c.Runners
	case JobAccountants:
		return &c.Accountants
	case JobMuscle:
		return &c.Muscle
	case JobLookouts:
		return &c.Lookouts
	case JobShooters:
		return &c.Shooters
	case JobBodyguards:
		return &c.Bodyguards
	case JobDrivers:
		return &c.Drivers
	case JobLawyers:
		return &c.Lawyers
	}
	return nil
}

// Idle is how many penguins have no job.
func (c Crew) Idle() int { return c.Total - c.Assigned() }

// Job returns the count for one job key.
func (c Crew) Job(key string) int {
	if p := c.ptr(key); p != nil {
		return *p
	}
	return 0
}

func crewKey(job string) string { return crewLevelKeyPrefix + job }

// putCrew records crew in a Levels map so production formulas can see it.
func putCrew(l Levels, c Crew) {
	l[crewKey("total")] = c.Total
	for _, j := range Jobs {
		l[crewKey(j)] = c.Job(j)
	}
}

// CrewCap is how many penguins a hideout can house: 10 + 10 per
// headquarters level.
func CrewCap(levels Levels) int { return 10 + 10*levels[Headquarters] }

// Morale is the crew's satisfaction in percent; it scales crew output only.
// Speakeasy +4 per level, headquarters +2 per level, district works +2 per
// level, and every 4 penguins of crew -1 (crowding). Clamped to 20..150.
func Morale(levels Levels) int {
	m := MoraleBase + 4*levels[Speakeasy] + 2*levels[Headquarters] + 2*levels[worksLevelKey] - levels[crewKey("total")]/4
	return max(MoraleMin, min(MoraleMax, m))
}

// crewOutput is the hourly production of assigned crew after morale.
func crewOutput(levels Levels) (fish, good, knowhow int64) {
	m := int64(Morale(levels))
	fish = int64(levels[crewKey(JobFishers)]) * FishPerFisher * m / 100
	good = int64(levels[crewKey(JobRunners)]) * GoodPerRunner * m / 100
	knowhow = int64(levels[crewKey(JobAccountants)]) * KnowhowPerAccount * m / 100
	return
}

// Errors returned by crew operations.
var (
	ErrBadCrew      = errors.New("hideout: invalid crew numbers")
	ErrCrewHousing  = errors.New("hideout: not enough housing for that crew")
	ErrCrewTooSmall = errors.New("hideout: assignment exceeds crew")
	ErrUnitCap      = errors.New("hideout: build or upgrade the building for that job first")
)

// Hire adds n idle penguins for n × CrewHireFish fish, up to CrewCap.
func (s *Service) Hire(ctx context.Context, userID string, n int) (View, error) {
	if n <= 0 || n > MaxHirePerCall {
		return View{}, ErrBadCrew
	}
	return s.crewChange(ctx, userID, func(c *hideoutRow, levels Levels) error {
		if c.crew.Total+n > CrewCap(levels) {
			return ErrCrewHousing
		}
		cost := Cost{Fish: int64(n) * CrewHireFish}
		if !CanAfford(c.stock, cost) {
			return ErrInsufficientStock
		}
		c.stock = Pay(c.stock, cost)
		c.crew.Total += n
		return nil
	})
}

// Dismiss sends n idle penguins home. No refund.
func (s *Service) Dismiss(ctx context.Context, userID string, n int) (View, error) {
	if n <= 0 {
		return View{}, ErrBadCrew
	}
	return s.crewChange(ctx, userID, func(c *hideoutRow, _ Levels) error {
		if n > c.crew.Idle() {
			return ErrCrewTooSmall
		}
		c.crew.Total -= n
		return nil
	})
}

// Assign sets every job count at once. The sum may not exceed the crew.
func (s *Service) Assign(ctx context.Context, userID string, jobs map[string]int) (View, error) {
	for k, v := range jobs {
		if v < 0 || !validJob(k) {
			return View{}, ErrBadCrew
		}
	}
	return s.crewChange(ctx, userID, func(c *hideoutRow, levels Levels) error {
		next := Crew{Total: c.crew.Total}
		for _, j := range Jobs {
			*next.ptr(j) = jobs[j]
			if cp := UnitCap(j, levels); cp >= 0 && jobs[j] > cp {
				return ErrUnitCap
			}
		}
		if next.Assigned() > next.Total {
			return ErrCrewTooSmall
		}
		c.crew = next
		return nil
	})
}

func validJob(k string) bool {
	for _, j := range Jobs {
		if j == k {
			return true
		}
	}
	return false
}

// crewChange settles goods at the old rates, applies change, and saves.
func (s *Service) crewChange(ctx context.Context, userID string, change func(*hideoutRow, Levels) error) (View, error) {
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
	if err := s.syncStock(ctx, tx, c, now); err != nil {
		return View{}, err
	}
	if err := change(c, c.levels()); err != nil {
		return View{}, err
	}
	if err := s.persistStock(ctx, tx, c); err != nil {
		return View{}, err
	}
	if err := persistCrew(ctx, tx, c); err != nil {
		return View{}, err
	}
	v, err := s.view(ctx, tx, c, now)
	if err != nil {
		return View{}, err
	}
	return v, tx.Commit(ctx)
}

func persistCrew(ctx context.Context, tx pgx.Tx, c *hideoutRow) error {
	_, err := tx.Exec(ctx,
		`UPDATE hideouts SET crew_total = $2, crew_fishers = $3, crew_runners = $4, crew_accountants = $5,
		 crew_muscle = $6, crew_lookouts = $7, crew_shooters = $8, crew_bodyguards = $9, crew_drivers = $10, crew_lawyers = $11 WHERE id = $1`,
		c.id, c.crew.Total, c.crew.Fishers, c.crew.Runners, c.crew.Accountants, c.crew.Muscle, c.crew.Lookouts,
		c.crew.Shooters, c.crew.Bodyguards, c.crew.Drivers, c.crew.Lawyers)
	if err != nil {
		return fmt.Errorf("hideout: persist crew: %w", err)
	}
	return nil
}
