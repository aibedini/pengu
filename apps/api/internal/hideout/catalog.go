// Package hideout implements a family's base in the penguin crime city:
// lazily accrued goods, buildings, and a timed build queue. All rules and numbers live
// server-side; the client only sends intent (which slot, which building).
package hideout

import (
	"math"
	"time"
)

// CatalogVersion identifies the balance numbers below. Bump it whenever a
// formula or constant changes so stored data can be interpreted.
const CatalogVersion = "hideout-v1.0.0"

// Goods. Fish is the street currency every hideout earns; each district
// controls one racket good.
const (
	Fish       = "fish"
	Ice        = "ice"
	Pearls     = "pearls"
	Contraband = "contraband"
	Arms       = "arms"
)

// AllResources is the stable order used in API responses.
var AllResources = []string{Fish, Ice, Pearls, Contraband, Arms}

// Building keys.
const (
	Headquarters = "headquarters"
	StashHouse   = "stash_house"
	FishMarket   = "fish_market"
	Racket       = "racket"
)

// Slot layout: slot 0 always holds the headquarters; slots 1..MaxSlot-1
// take any other building, one of each type.
const (
	HeadquartersSlot = 0
	MaxSlot          = 8
	MaxLevel         = 30

	// Milli is the storage unit: 1 good = 1000 milli.
	Milli = 1000

	maxBuildTime = 24 * time.Hour
)

// StartingFish is the fish a new hideout starts with (whole units).
const StartingFish = 500

// BuildingSpec is the balance definition of one building type.
type BuildingSpec struct {
	Key         string
	FishBase    float64 // fish cost of level 1
	FishGrowth  float64 // cost multiplier per level
	RacketFrom  int     // first level that also costs the district racket good (0 = never)
	RacketBase  float64
	TimeBase    time.Duration // build time of level 1
	TimeGrowth  float64
	Description string
}

// Catalog is the ordered list of buildings players can construct.
var Catalog = []BuildingSpec{
	{Key: Headquarters, FishBase: 250, FishGrowth: 1.6, RacketFrom: 3, RacketBase: 80, TimeBase: 300 * time.Second, TimeGrowth: 1.4,
		Description: "The family's seat. Caps the level of every other building."},
	{Key: StashHouse, FishBase: 160, FishGrowth: 1.5, TimeBase: 180 * time.Second, TimeGrowth: 1.35,
		Description: "Hidden storage. Raises the cap of every good."},
	{Key: FishMarket, FishBase: 120, FishGrowth: 1.45, TimeBase: 120 * time.Second, TimeGrowth: 1.35,
		Description: "A legitimate front that brings in fish."},
	{Key: Racket, FishBase: 200, FishGrowth: 1.5, TimeBase: 180 * time.Second, TimeGrowth: 1.35,
		Description: "Runs the district's racket and produces its good."},
}

// Spec returns the building spec for key.
func Spec(key string) (BuildingSpec, bool) {
	for _, s := range Catalog {
		if s.Key == key {
			return s, true
		}
	}
	return BuildingSpec{}, false
}

// Cost is a resource bill in whole units.
type Cost map[string]int64

// UpgradeCost returns the cost of building `level` of spec in a district
// whose racket good is `racket`.
func UpgradeCost(spec BuildingSpec, level int, racket string) Cost {
	c := Cost{Fish: int64(math.Round(spec.FishBase * math.Pow(spec.FishGrowth, float64(level-1))))}
	if spec.RacketFrom > 0 && level >= spec.RacketFrom {
		c[racket] = int64(math.Round(spec.RacketBase * math.Pow(spec.FishGrowth, float64(level-spec.RacketFrom))))
	}
	return c
}

// UpgradeTime returns how long building `level` of spec takes.
func UpgradeTime(spec BuildingSpec, level int) time.Duration {
	d := time.Duration(float64(spec.TimeBase) * math.Pow(spec.TimeGrowth, float64(level-1)))
	if d > maxBuildTime {
		d = maxBuildTime
	}
	return d.Round(time.Second)
}

// Levels maps building key -> level for one hideout (absent = not built).
type Levels map[string]int

// ProductionPerHour returns whole units produced per hour for each resource.
func ProductionPerHour(levels Levels, racket string) map[string]int64 {
	out := map[string]int64{}
	for _, r := range AllResources {
		out[r] = 0
	}
	out[Fish] = 30 + 40*int64(levels[FishMarket])
	out[racket] += 25 * int64(levels[Racket])
	return out
}

// StorageCap returns the per-good storage cap in whole units.
func StorageCap(levels Levels) int64 {
	return 2000 + 3000*int64(levels[StashHouse])
}
