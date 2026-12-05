package hideout

import (
	"testing"
	"time"
)

func TestCatalogIsConsistent(t *testing.T) {
	seen := map[string]bool{}
	for _, s := range Catalog {
		if seen[s.Key] {
			t.Fatalf("duplicate building %q", s.Key)
		}
		seen[s.Key] = true
		if s.Name == "" || s.Effect == "" || s.Description == "" {
			t.Fatalf("%q needs a name, description and effect", s.Key)
		}
	}
	for _, s := range Catalog {
		for _, r := range s.Requires {
			if !seen[r.Building] || r.Building == s.Key || r.Level < 1 {
				t.Fatalf("%q has a bad requirement %+v", s.Key, r)
			}
		}
	}
	// Every building fits a lot: slot 0 is headquarters, the rest take one each.
	if len(Catalog) > MaxSlot {
		t.Fatalf("%d buildings do not fit %d lots", len(Catalog), MaxSlot)
	}
}

func TestBoostBuildingsRaiseProduction(t *testing.T) {
	base := ProductionPerHour(Levels{FishMarket: 5, Racket: 4}, Ice)
	up := ProductionPerHour(Levels{FishMarket: 5, Racket: 4, Speakeasy: 10, UnionHall: 10}, Ice)
	if up[Fish] != base[Fish]*130/100 || up[Ice] != base[Ice]*130/100 {
		t.Fatalf("+30%% expected: base %v boosted %v", base, up)
	}
	maxed := ProductionPerHour(Levels{FishMarket: 5, Speakeasy: MaxLevel}, Ice)
	if maxed[Fish] != base[Fish]*190/100 {
		t.Fatalf("speakeasy must cap at +90%%: %d vs %d", maxed[Fish], base[Fish])
	}
}

func TestDiscountsAndSpeedup(t *testing.T) {
	spec, _ := Spec(Headquarters)
	full := UpgradeCost(spec, 6, Pearls)
	c := ConstructionCost(spec, 6, Pearls, Levels{FixerOffice: 10, SmugglerDock: 20})
	if c[Fish] != (full[Fish]*90+99)/100 || c[Pearls] != (full[Pearls]*80+99)/100 {
		t.Fatalf("discount wrong: full %v got %v", full, c)
	}
	c = ConstructionCost(spec, 6, Pearls, Levels{FixerOffice: MaxLevel, SmugglerDock: MaxLevel})
	if c[Fish] < full[Fish]/2 || c[Pearls] < full[Pearls]/2 {
		t.Fatalf("discount must cap at 50%%: %v", c)
	}
	if got := ConstructionCost(spec, 1, Pearls, Levels{}); got[Fish] != UpgradeCost(spec, 1, Pearls)[Fish] {
		t.Fatal("no discount buildings must mean full price")
	}
	d := UpgradeTime(spec, 5)
	if got := ConstructionTime(spec, 5, Levels{NightCrew: 10}); got != (d * 80 / 100).Round(time.Second) {
		t.Fatalf("night crew 10 = -20%%: %v vs %v", got, d)
	}
	if got := ConstructionTime(spec, 5, Levels{NightCrew: MaxLevel}); got != (d * 60 / 100).Round(time.Second) {
		t.Fatalf("night crew must cap at -40%%: %v", got)
	}
}

func TestRequirementsAndStorage(t *testing.T) {
	spec, _ := Spec(NightCrew)
	miss := MissingRequirements(spec, Levels{Headquarters: 5, FixerOffice: 1})
	if len(miss) != 1 || miss[0].Building != FixerOffice {
		t.Fatalf("missing = %+v", miss)
	}
	if len(MissingRequirements(spec, Levels{Headquarters: 6, FixerOffice: 2})) != 0 {
		t.Fatal("requirements met must unlock")
	}
	if StorageCap(Levels{StashHouse: 2, ColdStorage: 1}) != 2000+6000+5000 {
		t.Fatal("cold storage must add 5000 per level")
	}
}

func TestOptionsReflectHideout(t *testing.T) {
	bs := []Building{{Slot: 0, Key: Headquarters, Level: 3}, {Slot: 1, Key: FishMarket, Level: 3}}
	levels := Levels{Headquarters: 3, FishMarket: 3}
	opts := options(bs, levels, Ice)
	if len(opts) != len(Catalog) {
		t.Fatalf("one option per building, got %d", len(opts))
	}
	byKey := map[string]Option{}
	for _, o := range opts {
		byKey[o.Spec.Key] = o
	}
	if o := byKey[FishMarket]; o.Slot != 1 || o.Level != 3 || !o.NeedsHQ || o.Next.Level != 4 {
		t.Fatalf("fish market option = %+v", o)
	}
	if o := byKey[Speakeasy]; o.Slot != -1 || len(o.Missing) != 0 {
		t.Fatalf("speakeasy must be open at HQ 3 + market 3: %+v", o)
	}
	if o := byKey[ColdStorage]; len(o.Missing) != 2 {
		t.Fatalf("cold storage must miss HQ 6 and stash 5: %+v", o.Missing)
	}
}

func TestDistrictWorksBoostsRacket(t *testing.T) {
	base := ProductionPerHour(Levels{Racket: 4}, Pearls)
	up := ProductionPerHour(Levels{Racket: 4, worksLevelKey: 4}, Pearls)
	if up[Pearls] != base[Pearls]*120/100 || up[Fish] != base[Fish] {
		t.Fatalf("works 4 = +20%% pearls only: %v vs %v", up, base)
	}
	if WorksCost(1) != 2000 || WorksCost(2) != 3000 {
		t.Fatalf("works cost %d %d", WorksCost(1), WorksCost(2))
	}
}
