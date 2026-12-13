package httpapi

import (
	"testing"
	"time"

	"pengu/internal/hideout"
)

func TestCrimeSettle(t *testing.T) {
	t0 := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	c := crimeState{Energy: 4, EnergyAt: t0, Heat: 40, HeatAt: t0}
	c.settle(t0.Add(95 * time.Minute)) // 3 refills, 3 heat down, 5 min carried
	if c.Energy != 7 || !c.EnergyAt.Equal(t0.Add(90*time.Minute)) || c.Heat != 37 {
		t.Fatalf("settle: %+v", c)
	}
	c.settle(t0.Add(10 * time.Hour))
	if c.Energy != crimeMaxEnergy || c.Heat != 20 {
		t.Fatalf("long settle: %+v", c)
	}
	until := t0.Add(time.Hour)
	c.JailUntil = &until
	c.settle(t0.Add(10 * time.Hour))
	if c.JailUntil != nil {
		t.Fatal("served jail time stays")
	}
	if bailFish(&until, t0.Add(1*time.Minute)) != 60 || bailFish(&until, until) != 0 {
		t.Fatal("bail")
	}
	if bustChance(29, hideout.Crew{}) != 0 || bustChance(90, hideout.Crew{}) != 30 || bustChance(100, hideout.Crew{Lookouts: 10}) != 28 {
		t.Fatal("bust")
	}
	if crimeChance(hideout.Crew{}, 0) != 55 || crimeChance(hideout.Crew{Muscle: 30}, 0) != 95 || crimeChance(hideout.Crew{}, 15) != 20 {
		t.Fatal("chance")
	}
	seen := map[string]bool{}
	for _, j := range crimeJobs {
		if seen[j.Key] || j.FishMax < j.FishMin || j.Chapter < 1 || j.Chapter > len(crimeChapters) {
			t.Fatalf("bad job %+v", j)
		}
		seen[j.Key] = true
	}
}
