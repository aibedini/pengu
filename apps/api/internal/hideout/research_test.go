package hideout

import (
	"testing"
	"time"
)

func TestTechTreeIsConsistent(t *testing.T) {
	seen := map[string]bool{}
	for _, tc := range Techs {
		for _, r := range tc.Requires {
			if !seen[r] {
				t.Fatalf("%q requires %q, which must come earlier in the list", tc.Key, r)
			}
		}
		if seen[tc.Key] || tc.Cost <= 0 || tc.Name == "" || tc.Effect == "" {
			t.Fatalf("bad tech %+v", tc)
		}
		seen[tc.Key] = true
	}
	for _, b := range Catalog {
		if b.Tech != "" && !seen[b.Tech] {
			t.Fatalf("%q needs unknown tech %q", b.Key, b.Tech)
		}
	}
}

func TestTechBonuses(t *testing.T) {
	base := Levels{FishMarket: 5, Racket: 4, CountingRoom: 3, StashHouse: 2}
	with := Levels{FishMarket: 5, Racket: 4, CountingRoom: 3, StashHouse: 2}
	for _, k := range []string{TechProtectionMoney, TechLedgers, TechLooseFloorboards, TechBulkDeals} {
		with[techLevel(k)] = 1
	}
	p0, p1 := ProductionPerHour(base, Ice), ProductionPerHour(with, Ice)
	if p1[Fish] != p0[Fish]*105/100 || p1[Knowhow] != 33 || p0[Knowhow] != 30 || p1[Ice] != p0[Ice] {
		t.Fatalf("production base %v with techs %v", p0, p1)
	}
	if StorageCap(with) != StorageCap(base)*110/100 {
		t.Fatalf("storage %d vs %d", StorageCap(with), StorageCap(base))
	}
	spec, _ := Spec(Headquarters)
	if c0, c1 := ConstructionCost(spec, 4, Ice, base), ConstructionCost(spec, 4, Ice, with); c1[Fish] != (c0[Fish]*95+99)/100 {
		t.Fatalf("bulk deals cost %v vs %v", c1, c0)
	}
}

func TestKnowhowAccruesWithoutCap(t *testing.T) {
	t0 := time.Unix(1_700_000_000, 0)
	got := Accrue(Stock{Knowhow: 0}, map[string]int64{Knowhow: 3600}, 10*Milli, t0, t0.Add(time.Hour))
	if got[Knowhow] != 3600*Milli {
		t.Fatalf("know-how must ignore the goods cap: %d", got[Knowhow])
	}
}

func TestBuildingNeedsTech(t *testing.T) {
	levels := Levels{Headquarters: 3, FishMarket: 3}
	opts := options(nil, levels, Ice)
	for _, o := range opts {
		if o.Spec.Key == Speakeasy && !o.NeedsTech {
			t.Fatal("speakeasy must wait for prohibition")
		}
		if o.Spec.Key == CountingRoom && o.NeedsTech {
			t.Fatal("counting room needs no research")
		}
	}
	levels[techLevel(TechProhibition)] = 1
	for _, o := range options(nil, levels, Ice) {
		if o.Spec.Key == Speakeasy && o.NeedsTech {
			t.Fatal("prohibition must unlock the speakeasy")
		}
	}
}
