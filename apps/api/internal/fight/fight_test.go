package fight

import (
	"encoding/json"
	"errors"
	"testing"
)

func build(id string, p, g, s, t int) Build {
	b := DefaultBuild(id)
	b.Power, b.Guard, b.Speed, b.Tactics = p, g, s, t
	return b
}

func TestSimulateDeterministic(t *testing.T) {
	a := build("a", 14, 10, 8, 8)
	b := build("b", 8, 14, 10, 8)
	j1, _ := json.Marshal(Simulate(42, a, b))
	j2, _ := json.Marshal(Simulate(42, a, b))
	if string(j1) != string(j2) {
		t.Fatal("same seed + inputs produced different logs")
	}
	j3, _ := json.Marshal(Simulate(43, a, b))
	if string(j1) == string(j3) {
		t.Fatal("different seeds produced identical logs")
	}
}

func TestSimulateInvariants(t *testing.T) {
	a := build("a", 14, 10, 8, 8)
	b := build("b", 8, 14, 10, 8)
	for seed := int64(0); seed < 200; seed++ {
		o := Simulate(seed, a, b)
		if len(o.Events) == 0 || o.Events[len(o.Events)-1].Type != "END" {
			t.Fatalf("seed %d: last event must be END", seed)
		}
		for i, e := range o.Events {
			if e.Seq != i {
				t.Fatalf("seed %d: seq gap at %d", seed, i)
			}
		}
		if o.Exchanges < 1 || o.Exchanges > MaxExchanges {
			t.Fatalf("seed %d: exchanges %d out of range", seed, o.Exchanges)
		}
		switch o.Result {
		case Win:
			if o.HPB > 0 && !o.ByJudges {
				t.Fatalf("seed %d: win without KO or judges", seed)
			}
		case Loss:
			if o.HPA > 0 && !o.ByJudges {
				t.Fatalf("seed %d: loss without KO or judges", seed)
			}
		}
	}
}

func TestMirrorFlipsResult(t *testing.T) {
	o := Simulate(9, build("a", 18, 10, 6, 6), build("b", 10, 10, 10, 10))
	m := Mirror(o)
	if m.HPA != o.HPB || m.HPB != o.HPA {
		t.Fatal("mirror must swap HP")
	}
	if (o.Result == Win) != (m.Result == Loss) {
		t.Fatalf("mirror result %s for %s", m.Result, o.Result)
	}
}

func TestValidate(t *testing.T) {
	ok := DefaultBuild("x")
	if err := ok.Validate(1); err != nil {
		t.Fatalf("default build invalid: %v", err)
	}
	cases := []struct {
		name string
		b    Build
		want error
	}{
		{"budget", build("x", 18, 18, 4, 4), ErrBudget},
		{"stat", build("x", 20, 10, 5, 5), ErrStat},
		{"card", func() Build { b := ok; b.Plan[1] = "KICK"; return b }(), ErrCard},
		{"trigger", func() Build { b := ok; b.Finisher = "NOW"; return b }(), ErrTrigger},
		{"repeat", func() Build { b := ok; b.Perks = []Perk{PerkRage, PerkRage}; return b }(), ErrTooMany},
		{"unknown perk", func() Build { b := ok; b.Perks = []Perk{"FLY"}; return b }(), ErrPerk},
	}
	for _, c := range cases {
		if err := c.b.Validate(1); !errors.Is(err, c.want) {
			t.Errorf("%s: got %v, want %v", c.name, err, c.want)
		}
	}
	two := ok
	two.Perks = []Perk{PerkRage, PerkRage}
	if err := two.Validate(2); !errors.Is(err, ErrPerk) {
		t.Errorf("repeated perk: got %v", err)
	}
}

func TestNormalize(t *testing.T) {
	b := DefaultBuild("x")
	b.Perks = []Perk{PerkRage, PerkWall, PerkHunter}
	if n := b.Normalize(1); len(n.Perks) != 1 || n.Perks[0] != PerkRage {
		t.Fatalf("normalize should keep the first perk, got %v", n.Perks)
	}
	bad := build("x", 18, 18, 18, 18)
	if n := bad.Normalize(3); n.Power != 10 {
		t.Fatal("an invalid build must fall back to the default")
	}
}

func TestPerkSlotsAndPhases(t *testing.T) {
	for lvl, want := range map[int]int{1: 1, 2: 1, 3: 2, 5: 2, 6: 3, 20: 3} {
		if got := PerkSlots(lvl); got != want {
			t.Errorf("PerkSlots(%d)=%d want %d", lvl, got, want)
		}
	}
	for ex, want := range map[int]int{1: 0, 4: 0, 5: 1, 8: 1, 9: 2, 15: 2} {
		if got := PhaseOf(ex); got != want {
			t.Errorf("PhaseOf(%d)=%d want %d", ex, got, want)
		}
	}
	if !Beats(CardRush, CardFeint) || !Beats(CardFeint, CardGuard) || !Beats(CardGuard, CardRush) || Beats(CardRush, CardRush) {
		t.Fatal("card triangle broken")
	}
}

func TestSeedDependsOnEveryInput(t *testing.T) {
	base := Seed("s", "f", "a", "b")
	if base != Seed("s", "f", "a", "b") {
		t.Fatal("seed not stable")
	}
	for _, other := range []int64{Seed("t", "f", "a", "b"), Seed("s", "g", "a", "b"), Seed("s", "f", "c", "b"), Seed("s", "f", "a", "c")} {
		if other == base {
			t.Fatal("seed ignores an input")
		}
	}
	if SecretHash("x") == SecretHash("y") || len(SecretHash("x")) != 64 {
		t.Fatal("secret hash broken")
	}
}

func TestExplain(t *testing.T) {
	a, b := build("a", 10, 10, 10, 10), build("b", 10, 10, 10, 10)
	o := Simulate(5, a, b)
	if ex, _ := Explain(a, b, o); len(ex) == 0 {
		t.Fatal("explain returned nothing")
	}
}

// TestBalance guards the tuning targets with a fixed sample (deterministic).
func TestBalance(t *testing.T) {
	if testing.Short() {
		t.Skip("balance sweep")
	}
	names := []string{"balanced", "bruiser", "tank", "speedster", "trickster", "glass"}
	plan := [3]Card{CardGuard, CardFeint, CardRush}
	for _, x := range names {
		for _, y := range names {
			tl := Run(ArchetypeBuild(x, plan, TriggerOpponentLow), ArchetypeBuild(y, plan, TriggerOpponentLow), 600, 1)
			if r := tl.WinRateA(); r < 0.25 || r > 0.75 {
				t.Errorf("%s vs %s: win rate %.2f outside 25-75%%", x, y, r)
			}
		}
	}
	mirror := Run(DefaultBuild("a"), DefaultBuild("b"), 2000, 7)
	if d := mirror.DrawRate(); d > 0.02 {
		t.Errorf("draw rate %.3f too high", d)
	}
	if avg := mirror.AvgExchanges(); avg < 7 || avg > 14 {
		t.Errorf("average fight length %.1f exchanges", avg)
	}
}

func TestAnalyzeDeterministicAndUseful(t *testing.T) {
	me := DefaultBuild("a")
	opp := DefaultBuild("b")
	opp.Plan = [3]Card{CardRush, CardRush, CardRush} // GUARD beats RUSH everywhere
	me.Plan = [3]Card{CardFeint, CardFeint, CardFeint}
	a1, a2 := Analyze(11, me, opp), Analyze(11, me, opp)
	if a1.Baseline != a2.Baseline || len(a1.WhatIfs) != 6 {
		t.Fatalf("analysis not deterministic or incomplete: %+v", a1)
	}
	if a1.Best == nil || a1.Best.Card != CardGuard {
		t.Fatalf("best change should be GUARD, got %+v", a1.Best)
	}
}
