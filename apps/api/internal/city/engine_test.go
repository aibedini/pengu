package city

import (
	"testing"
	"time"
)

func TestAccrueProducesAndCaps(t *testing.T) {
	t0 := time.Unix(1_700_000_000, 0)
	perHour := map[string]int64{Ice: 3600} // 1 unit per second
	got := Accrue(Stock{Ice: 0}, perHour, 10*Milli, t0, t0.Add(5*time.Second))
	if got[Ice] != 5*Milli {
		t.Fatalf("5s at 1/s = %d milli, want %d", got[Ice], 5*Milli)
	}
	got = Accrue(Stock{Ice: 0}, perHour, 10*Milli, t0, t0.Add(time.Hour))
	if got[Ice] != 10*Milli {
		t.Fatalf("capped = %d, want %d", got[Ice], 10*Milli)
	}
}

func TestAccrueKeepsOverCapAndIgnoresBackwardsTime(t *testing.T) {
	t0 := time.Unix(1_700_000_000, 0)
	perHour := map[string]int64{Ice: 3600}
	got := Accrue(Stock{Ice: 50 * Milli}, perHour, 10*Milli, t0, t0.Add(time.Hour))
	if got[Ice] != 50*Milli {
		t.Fatalf("over-cap stock changed: %d", got[Ice])
	}
	got = Accrue(Stock{Ice: 1}, perHour, 10*Milli, t0, t0.Add(-time.Hour))
	if got[Ice] != 1 {
		t.Fatalf("backwards time changed stock: %d", got[Ice])
	}
}

func TestAccrueSplitNeverExceedsSingleStep(t *testing.T) {
	t0 := time.Unix(1_700_000_000, 0)
	perHour := map[string]int64{Ice: 70}
	one := Accrue(Stock{}, perHour, 1_000_000*Milli, t0, t0.Add(10*time.Minute))
	split := Stock{}
	for i := 0; i < 600; i++ {
		split = Accrue(split, perHour, 1_000_000*Milli, t0.Add(time.Duration(i)*time.Second), t0.Add(time.Duration(i+1)*time.Second))
	}
	if split[Ice] > one[Ice] || one[Ice]-split[Ice] > 600 {
		t.Fatalf("split=%d single=%d: split must not exceed single and lose < 1 milli per step", split[Ice], one[Ice])
	}
}

func TestCostsAndTimesGrow(t *testing.T) {
	spec, _ := Spec(TownHall)
	if c := UpgradeCost(spec, 1, Fish); c[Ice] != 250 || c[Fish] != 0 {
		t.Fatalf("town hall L1 cost = %v", c)
	}
	if c := UpgradeCost(spec, 3, Fish); c[Fish] != 80 {
		t.Fatalf("town hall L3 must cost island luxury: %v", c)
	}
	if UpgradeTime(spec, 5) <= UpgradeTime(spec, 4) {
		t.Fatal("build time must grow with level")
	}
	if UpgradeTime(spec, MaxLevel) > maxBuildTime {
		t.Fatal("build time must be capped")
	}
}

func TestPayAndAfford(t *testing.T) {
	s := Stock{Ice: 100 * Milli}
	if !CanAfford(s, Cost{Ice: 100}) || CanAfford(s, Cost{Ice: 101}) {
		t.Fatal("CanAfford boundary wrong")
	}
	if got := Pay(s, Cost{Ice: 40}); got[Ice] != 60*Milli || s[Ice] != 100*Milli {
		t.Fatalf("Pay = %v (input mutated: %v)", got, s)
	}
}
