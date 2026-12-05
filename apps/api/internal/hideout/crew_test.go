package hideout

import "testing"

func TestMoraleAndCrewOutput(t *testing.T) {
	l := Levels{Headquarters: 1}
	putCrew(l, Crew{Total: 20, Fishers: 10, Runners: 5, Accountants: 5})
	if m := Morale(l); m != 80+2-5 {
		t.Fatalf("morale = %d, want 77", m)
	}
	fish, good, kh := crewOutput(l)
	if fish != 10*3*77/100 || good != 5*2*77/100 || kh != 5*77/100 {
		t.Fatalf("crew output = %d %d %d", fish, good, kh)
	}
	base := ProductionPerHour(Levels{Headquarters: 1}, Ice)
	with := ProductionPerHour(l, Ice)
	if with[Fish] != base[Fish]+fish || with[Ice] != base[Ice]+good || with[Knowhow] != kh {
		t.Fatalf("production with crew %v, base %v", with, base)
	}
	putCrew(l, Crew{Total: 1000})
	if Morale(l) != MoraleMin {
		t.Fatalf("crowded morale = %d", Morale(l))
	}
	if CrewCap(Levels{Headquarters: 3}) != 40 {
		t.Fatalf("cap = %d", CrewCap(Levels{Headquarters: 3}))
	}
}

func TestLoot(t *testing.T) {
	stock := Stock{Fish: 1300 * Milli, Ice: 300 * Milli, Arms: 800 * Milli}
	// Exposed above 300: fish 1000, arms 500. Carry 300 splits 2:1.
	got := Loot(stock, 300, 300)
	if got[Fish] != 200 || got[Arms] != 100 || got[Ice] != 0 {
		t.Fatalf("loot = %v", got)
	}
	if got := Loot(stock, 300, 10000); got[Fish] != 1000 || got[Arms] != 500 {
		t.Fatalf("loot everything exposed = %v", got)
	}
	if got := Loot(stock, 5000, 100); len(got) != 0 {
		t.Fatalf("all protected = %v", got)
	}
	if WinChance(0, 10) != 0 || WinChance(10, 10) != 0.5 {
		t.Fatal("win chance")
	}
}
