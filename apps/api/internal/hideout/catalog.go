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
const CatalogVersion = "hideout-v1.4.0"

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
	Speakeasy    = "speakeasy"
	UnionHall    = "union_hall"
	FixerOffice  = "fixer_office"
	SmugglerDock = "smuggler_dock"
	NightCrew    = "night_crew"
	ColdStorage  = "cold_storage"
	CountingRoom = "counting_room"
	Armory       = "armory"
	Garage       = "garage"
	Bunker       = "bunker"
	LawOffice    = "law_office"
	Watchtower   = "watchtower"
	PawnShop     = "pawn_shop"
	Gym          = "gym"
	PrintShop    = "print_shop"
	RadioRoom    = "radio_room"
	Clinic       = "clinic"
)

// Slot layout: slot 0 always holds the headquarters; slots 1..MaxSlot-1
// take any other building, one of each type.
const (
	HeadquartersSlot = 0
	MaxSlot          = 22
	MaxLevel         = 30

	// Milli is the storage unit: 1 good = 1000 milli.
	Milli = 1000

	maxBuildTime = 24 * time.Hour
)

// StartingFish is the fish a new hideout starts with (whole units).
const StartingFish = 500

// Requirement is a building level that must exist before a new building
// can be founded. Upgrades of an existing building only need headquarters.
type Requirement struct {
	Building string
	Level    int
}

// BuildingSpec is the balance definition of one building type.
type BuildingSpec struct {
	Key         string
	Name        string
	FishBase    float64 // fish cost of level 1
	FishGrowth  float64 // cost multiplier per level
	RacketFrom  int     // first level that also costs the district racket good (0 = never)
	RacketBase  float64
	TimeBase    time.Duration // build time of level 1
	TimeGrowth  float64
	Description string
	Effect      string // what each level does, in one line
	Requires    []Requirement
	Tech        string // research needed to found it ("" = none)
}

// Catalog is the ordered list of buildings players can construct.
var Catalog = []BuildingSpec{
	{Key: Headquarters, Name: "Headquarters", FishBase: 250, FishGrowth: 1.6, RacketFrom: 3, RacketBase: 80, TimeBase: 300 * time.Second, TimeGrowth: 1.4,
		Description: "The family's seat. Caps the level of every other building.",
		Effect:      "Every other building can reach the headquarters level."},
	{Key: StashHouse, Name: "Stash house", FishBase: 160, FishGrowth: 1.5, TimeBase: 180 * time.Second, TimeGrowth: 1.35,
		Description: "Hidden storage under the floorboards.",
		Effect:      "+3,000 storage for every good per level."},
	{Key: FishMarket, Name: "Fish market", FishBase: 120, FishGrowth: 1.45, TimeBase: 120 * time.Second, TimeGrowth: 1.35,
		Description: "A legitimate front that brings in fish.",
		Effect:      "+40 fish per hour per level."},
	{Key: Racket, Name: "Racket", FishBase: 200, FishGrowth: 1.5, TimeBase: 180 * time.Second, TimeGrowth: 1.35,
		Description: "Runs the district's racket and produces its good.",
		Effect:      "+25 of the district good per hour per level."},
	{Key: CountingRoom, Name: "Counting room", FishBase: 100, FishGrowth: 1.45, TimeBase: 150 * time.Second, TimeGrowth: 1.35,
		Description: "Penguin accountants who know where every fish went.",
		Effect:      "+10 know-how per hour per level. Know-how pays for research."},
	{Key: Speakeasy, Name: "Speakeasy", FishBase: 300, FishGrowth: 1.5, TimeBase: 600 * time.Second, TimeGrowth: 1.35,
		Requires: []Requirement{{Headquarters, 2}, {FishMarket, 3}}, Tech: TechProhibition,
		Description: "A back-room bar where the neighbourhood spends its fish.",
		Effect:      "+3% fish production per level, up to +90%."},
	{Key: UnionHall, Name: "Union hall", FishBase: 350, FishGrowth: 1.5, RacketFrom: 2, RacketBase: 60, TimeBase: 720 * time.Second, TimeGrowth: 1.35,
		Tech:        TechLaborOrganizing,
		Requires:    []Requirement{{Headquarters, 3}, {Racket, 3}},
		Description: "The family runs the workers who run the racket.",
		Effect:      "+3% district-good production per level, up to +90%."},
	{Key: FixerOffice, Name: "Fixer's office", FishBase: 400, FishGrowth: 1.45, TimeBase: 900 * time.Second, TimeGrowth: 1.35,
		Tech:        TechBribery,
		Requires:    []Requirement{{Headquarters, 3}},
		Description: "A fixer who knows which inspector to pay.",
		Effect:      "-1% fish cost of construction per level, up to -50%."},
	{Key: SmugglerDock, Name: "Smuggler's dock", FishBase: 450, FishGrowth: 1.45, RacketFrom: 1, RacketBase: 80, TimeBase: 900 * time.Second, TimeGrowth: 1.35,
		Tech:        TechNightBoats,
		Requires:    []Requirement{{Headquarters, 4}, {Racket, 2}},
		Description: "Night boats that bring goods in without paperwork.",
		Effect:      "-1% district-good cost of construction per level, up to -50%."},
	{Key: NightCrew, Name: "Night crew", FishBase: 600, FishGrowth: 1.5, RacketFrom: 1, RacketBase: 120, TimeBase: 1200 * time.Second, TimeGrowth: 1.4,
		Tech:        TechOffTheBooks,
		Requires:    []Requirement{{Headquarters, 5}, {FixerOffice, 2}},
		Description: "Builders who work after dark and ask no questions.",
		Effect:      "-2% construction time per level, up to -40%."},
	{Key: ColdStorage, Name: "Cold storage", FishBase: 700, FishGrowth: 1.5, RacketFrom: 1, RacketBase: 150, TimeBase: 900 * time.Second, TimeGrowth: 1.35,
		Tech:        TechRefrigeration,
		Requires:    []Requirement{{Headquarters, 6}, {StashHouse, 5}},
		Description: "A big freezer by the docks. Big, but not hidden.",
		Effect:      "+5,000 storage for every good per level."},
	{Key: Gym, Name: "Gym", FishBase: 350, FishGrowth: 1.5, TimeBase: 600 * time.Second, TimeGrowth: 1.35,
		Tech:        TechStreetTraining,
		Requires:    []Requirement{{Headquarters, 3}},
		Description: "Punching bags, a boxing ring and a coach who never smiles.",
		Effect:      "+1% attack and defence of the crew per level, up to +30%."},
	{Key: Garage, Name: "Garage", FishBase: 400, FishGrowth: 1.5, RacketFrom: 2, RacketBase: 60, TimeBase: 720 * time.Second, TimeGrowth: 1.35,
		Tech:        TechGetawayCars,
		Requires:    []Requirement{{Headquarters, 3}},
		Description: "Fast cars with fake plates.",
		Effect:      "Room for 5 drivers per level. Drivers carry a lot of loot home."},
	{Key: Armory, Name: "Armory", FishBase: 500, FishGrowth: 1.5, RacketFrom: 1, RacketBase: 80, TimeBase: 900 * time.Second, TimeGrowth: 1.35,
		Tech:        TechGunsmith,
		Requires:    []Requirement{{Headquarters, 4}, {Gym, 2}},
		Description: "A locked room full of things nobody talks about.",
		Effect:      "Room for 5 shooters per level. Shooters hit hard but defend badly."},
	{Key: Bunker, Name: "Bunker", FishBase: 500, FishGrowth: 1.5, RacketFrom: 1, RacketBase: 80, TimeBase: 900 * time.Second, TimeGrowth: 1.35,
		Tech:        TechFortify,
		Requires:    []Requirement{{Headquarters, 4}},
		Description: "Steel doors, sandbags and a back way out.",
		Effect:      "Room for 5 bodyguards per level and +5% defence per level, up to +50%."},
	{Key: LawOffice, Name: "Law office", FishBase: 700, FishGrowth: 1.5, RacketFrom: 1, RacketBase: 120, TimeBase: 1200 * time.Second, TimeGrowth: 1.4,
		Tech:        TechLegalTeam,
		Requires:    []Requirement{{Headquarters, 5}, {FixerOffice, 2}},
		Description: "Lawyers in good suits who get your penguins out of trouble.",
		Effect:      "Room for 2 lawyers per level. Lawyers cut losses in fights and heat from raids."},
	{Key: Watchtower, Name: "Watchtower", FishBase: 250, FishGrowth: 1.45, TimeBase: 400 * time.Second, TimeGrowth: 1.35,
		Tech:        TechWatchPosts,
		Requires:    []Requirement{{Headquarters, 2}},
		Description: "A rooftop with a good view of every street.",
		Effect:      "Counts as 2 more lookouts per level when spying and catching spies."},
	{Key: PawnShop, Name: "Pawn shop", FishBase: 300, FishGrowth: 1.45, TimeBase: 500 * time.Second, TimeGrowth: 1.35,
		Tech:        TechFence,
		Requires:    []Requirement{{Headquarters, 3}},
		Description: "Buys anything, asks nothing.",
		Effect:      "+5% loot from raids and street gangs per level, up to +50%."},
	{Key: PrintShop, Name: "Print shop", FishBase: 450, FishGrowth: 1.45, TimeBase: 900 * time.Second, TimeGrowth: 1.35,
		Tech:        TechPrintingPress,
		Requires:    []Requirement{{Headquarters, 4}, {CountingRoom, 4}},
		Description: "Pamphlets, posters and the occasional fake document.",
		Effect:      "+15 know-how per hour per level."},
	{Key: RadioRoom, Name: "Radio room", FishBase: 600, FishGrowth: 1.5, RacketFrom: 1, RacketBase: 100, TimeBase: 1200 * time.Second, TimeGrowth: 1.4,
		Tech:        TechWiretap,
		Requires:    []Requirement{{Headquarters, 5}, {Watchtower, 3}},
		Description: "Headphones, a police scanner and a lot of coffee.",
		Effect:      "Opens harder spy missions; +2% damage to the district boss per level, up to +40%."},
	{Key: Clinic, Name: "Clinic", FishBase: 550, FishGrowth: 1.5, RacketFrom: 2, RacketBase: 80, TimeBase: 1000 * time.Second, TimeGrowth: 1.35,
		Tech:        TechStreetDoctor,
		Requires:    []Requirement{{Headquarters, 4}},
		Description: "A doctor who patches penguins up and never calls the police.",
		Effect:      "Brings back 5% of the crew lost in a fight per level, up to 50%."},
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
	b := bonuses(levels)
	crewFish, crewGood, crewKnowhow := crewOutput(levels)
	out[Fish] = boosted(30+40*int64(levels[FishMarket])+crewFish, levels[Speakeasy], 3, 90) * int64(100+b.FishPct) / 100
	out[racket] += boosted(25*int64(levels[Racket])+crewGood, levels[UnionHall], 3, 90) *
		int64(100+b.RacketPct+WorksPctPerLevel*levels[worksLevelKey]) / 100
	out[Knowhow] = (10*int64(levels[CountingRoom]) + 15*int64(levels[PrintShop]) + crewKnowhow) * int64(100+b.KnowhowPct) / 100
	return out
}

// boosted returns base raised by pctPerLevel% per level, capped at maxPct%.
func boosted(base int64, level, pctPerLevel, maxPct int) int64 {
	return base * int64(100+min(level*pctPerLevel, maxPct)) / 100
}

// reduced returns n lowered by pctPerLevel% per level, capped at maxPct%,
// rounded up so a discount never makes something free.
func reduced(n int64, level, pctPerLevel, maxPct int) int64 {
	keep := int64(100 - min(level*pctPerLevel, maxPct))
	return (n*keep + 99) / 100
}

// ConstructionCost is UpgradeCost after the hideout's discount buildings.
func ConstructionCost(spec BuildingSpec, level int, racket string, levels Levels) Cost {
	c := UpgradeCost(spec, level, racket)
	cut := bonuses(levels).CostCutPct
	for r, v := range c {
		if r == Fish {
			v = reduced(v, levels[FixerOffice], 1, 50)
		} else {
			v = reduced(v, levels[SmugglerDock], 1, 50)
		}
		c[r] = reduced(v, cut, 1, 50)
	}
	return c
}

// ConstructionTime is UpgradeTime after the night crew's speed-up.
func ConstructionTime(spec BuildingSpec, level int, levels Levels) time.Duration {
	d := UpgradeTime(spec, level)
	keep := 100 - min(levels[NightCrew]*2, 40)
	d = d * time.Duration(keep) / 100
	if cut := bonuses(levels).TimeCutPct; cut > 0 {
		d = d * time.Duration(100-min(cut, 30)) / 100
	}
	return d.Round(time.Second)
}

// MissingRequirements returns the requirements of spec that levels does not
// meet yet. Empty means the building can be founded.
func MissingRequirements(spec BuildingSpec, levels Levels) []Requirement {
	var out []Requirement
	for _, r := range spec.Requires {
		if levels[r.Building] < r.Level {
			out = append(out, r)
		}
	}
	return out
}

// StorageCap returns the per-good storage cap in whole units.
func StorageCap(levels Levels) int64 {
	base := 2000 + 3000*int64(levels[StashHouse]) + 5000*int64(levels[ColdStorage])
	return base * int64(100+bonuses(levels).StoragePct) / 100
}
