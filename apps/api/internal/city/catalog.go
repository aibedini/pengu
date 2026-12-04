// Package city implements the city-building core: lazily accrued
// resources, buildings, and a timed build queue. All rules and numbers live
// server-side; the client only sends intent (which slot, which building).
package city

import (
	"math"
	"time"
)

// CatalogVersion identifies the balance numbers below. Bump it whenever a
// formula or constant changes so stored data can be interpreted.
const CatalogVersion = "city-v1.0.0"

// Resource keys. Ice is the universal building material; every island has
// one luxury resource.
const (
	Ice     = "ice"
	Fish    = "fish"
	Stone   = "stone"
	Crystal = "crystal"
	Salt    = "salt"
)

// AllResources is the stable order used in API responses.
var AllResources = []string{Ice, Fish, Stone, Crystal, Salt}

// Building keys.
const (
	TownHall       = "town_hall"
	Warehouse      = "warehouse"
	IceQuarry      = "ice_quarry"
	LuxuryWorkshop = "luxury_workshop"
)

// Slot layout: slot 0 always holds the town hall; slots 1..MaxSlot-1 take
// any other building, one of each type.
const (
	TownHallSlot = 0
	MaxSlot      = 8
	MaxLevel     = 30

	// Milli is the storage unit: 1 resource = 1000 milli.
	Milli = 1000

	maxBuildTime = 24 * time.Hour
)

// StartingIce is the ice a new city starts with (whole units).
const StartingIce = 500

// BuildingSpec is the balance definition of one building type.
type BuildingSpec struct {
	Key         string
	IceBase     float64 // ice cost of level 1
	IceGrowth   float64 // cost multiplier per level
	LuxuryFrom  int     // first level that also costs the island luxury (0 = never)
	LuxuryBase  float64
	TimeBase    time.Duration // build time of level 1
	TimeGrowth  float64
	Description string
}

// Catalog is the ordered list of buildings players can construct.
var Catalog = []BuildingSpec{
	{Key: TownHall, IceBase: 250, IceGrowth: 1.6, LuxuryFrom: 3, LuxuryBase: 80, TimeBase: 300 * time.Second, TimeGrowth: 1.4,
		Description: "Caps the level of every other building."},
	{Key: Warehouse, IceBase: 160, IceGrowth: 1.5, TimeBase: 180 * time.Second, TimeGrowth: 1.35,
		Description: "Raises the storage cap of every resource."},
	{Key: IceQuarry, IceBase: 120, IceGrowth: 1.45, TimeBase: 120 * time.Second, TimeGrowth: 1.35,
		Description: "Produces ice."},
	{Key: LuxuryWorkshop, IceBase: 200, IceGrowth: 1.5, TimeBase: 180 * time.Second, TimeGrowth: 1.35,
		Description: "Produces the island's luxury resource."},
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

// UpgradeCost returns the cost of building `level` of spec on an island
// whose luxury is `luxury`.
func UpgradeCost(spec BuildingSpec, level int, luxury string) Cost {
	c := Cost{Ice: int64(math.Round(spec.IceBase * math.Pow(spec.IceGrowth, float64(level-1))))}
	if spec.LuxuryFrom > 0 && level >= spec.LuxuryFrom {
		c[luxury] = int64(math.Round(spec.LuxuryBase * math.Pow(spec.IceGrowth, float64(level-spec.LuxuryFrom))))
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

// Levels maps building key -> level for one city (absent = not built).
type Levels map[string]int

// ProductionPerHour returns whole units produced per hour for each resource.
func ProductionPerHour(levels Levels, luxury string) map[string]int64 {
	out := map[string]int64{}
	for _, r := range AllResources {
		out[r] = 0
	}
	out[Ice] = 30 + 40*int64(levels[IceQuarry])
	out[luxury] += 25 * int64(levels[LuxuryWorkshop])
	return out
}

// StorageCap returns the per-resource storage cap in whole units.
func StorageCap(levels Levels) int64 {
	return 2000 + 3000*int64(levels[Warehouse])
}
