package hideout

import (
	"testing"
	"time"
)

func TestAccrueProducesAndCaps(t *testing.T) {
	t0 := time.Unix(1_700_000_000, 0)
	perHour := map[string]int64{Fish: 3600} // 1 unit per second
	got := Accrue(Stock{Fish: 0}, perHour, 10*Milli, t0, t0.Add(5*time.Second))
	if got[Fish] != 5*Milli {
		t.Fatalf("5s at 1/s = %d milli, want %d", got[Fish], 5*Milli)
	}
	got = Accrue(Stock{Fish: 0}, perHour, 10*Milli, t0, t0.Add(time.Hour))
	if got[Fish] != 10*Milli {
		t.Fatalf("capped = %d, want %d", got[Fish], 10*Milli)
	}
}

func TestAccrueKeepsOverCapAndIgnoresBackwardsTime(t *testing.T) {
	t0 := time.Unix(1_700_000_000, 0)
	perHour := map[string]int64{Fish: 3600}
	got := Accrue(Stock{Fish: 50 * Milli}, perHour, 10*Milli, t0, t0.Add(time.Hour))
	if got[Fish] != 50*Milli {
		t.Fatalf("over-cap stock changed: %d", got[Fish])
	}
	got = Accrue(Stock{Fish: 1}, perHour, 10*Milli, t0, t0.Add(-time.Hour))
	if got[Fish] != 1 {
		t.Fatalf("backwards time changed stock: %d", got[Fish])
	}
}

func TestAccrueSplitNeverExceedsSingleStep(t *testing.T) {
	t0 := time.Unix(1_700_000_000, 0)
	perHour := map[string]int64{Fish: 70}
	one := Accrue(Stock{}, perHour, 1_000_000*Milli, t0, t0.Add(10*time.Minute))
	split := Stock{}
	for i := 0; i < 600; i++ {
		split = Accrue(split, perHour, 1_000_000*Milli, t0.Add(time.Duration(i)*time.Second), t0.Add(time.Duration(i+1)*time.Second))
	}
	if split[Fish] > one[Fish] || one[Fish]-split[Fish] > 600 {
		t.Fatalf("split=%d single=%d: split must not exceed single and lose < 1 milli per step", split[Fish], one[Fish])
	}
}

func TestCostsAndTimesGrow(t *testing.T) {
	spec, _ := Spec(Headquarters)
	if c := UpgradeCost(spec, 1, Pearls); c[Fish] != 250 || c[Pearls] != 0 {
		t.Fatalf("headquarters L1 cost = %v", c)
	}
	if c := UpgradeCost(spec, 3, Pearls); c[Pearls] != 80 {
		t.Fatalf("headquarters L3 must cost the district racket good: %v", c)
	}
	if UpgradeTime(spec, 5) <= UpgradeTime(spec, 4) {
		t.Fatal("build time must grow with level")
	}
	if UpgradeTime(spec, MaxLevel) > maxBuildTime {
		t.Fatal("build time must be capped")
	}
}

func TestPayAndAfford(t *testing.T) {
	s := Stock{Fish: 100 * Milli}
	if !CanAfford(s, Cost{Fish: 100}) || CanAfford(s, Cost{Fish: 101}) {
		t.Fatal("CanAfford boundary wrong")
	}
	if got := Pay(s, Cost{Fish: 40}); got[Fish] != 60*Milli || s[Fish] != 100*Milli {
		t.Fatalf("Pay = %v (input mutated: %v)", got, s)
	}
}

func TestNextLevelGain(t *testing.T) {
	levels := Levels{Headquarters: 1}
	g := nextLevelGain(levels, Ice, FishMarket)
	if g[Fish] != 40 || len(g) != 1 {
		t.Fatalf("fish market gain = %v, want fish +40 only", g)
	}
	g = nextLevelGain(levels, Ice, StashHouse)
	if g["storage"] != 3000 {
		t.Fatalf("stash house gain = %v, want storage +3000", g)
	}
	g = nextLevelGain(levels, Ice, Headquarters)
	if g["crewCap"] != 10 {
		t.Fatalf("headquarters gain = %v, want crewCap +10", g)
	}
	if levels[FishMarket] != 0 {
		t.Fatal("nextLevelGain changed the input levels")
	}
}
