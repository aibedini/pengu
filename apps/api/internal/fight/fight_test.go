package fight

import (
	"encoding/json"
	"testing"
)

func combatant(id string, power, guard, speed, tactics int, effect bool) Combatant {
	return Combatant{UserID: id, Power: power, Guard: guard, Speed: speed, Tactics: tactics, HasEffect: effect}
}

func TestSimulateDeterministic(t *testing.T) {
	a := combatant("a", 12, 8, 9, 7, true)
	b := combatant("b", 11, 9, 8, 6, false)

	o1 := Simulate(42, a, b, 3, 1)
	o2 := Simulate(42, a, b, 3, 1)

	j1, err := json.Marshal(o1)
	if err != nil {
		t.Fatal(err)
	}
	j2, err := json.Marshal(o2)
	if err != nil {
		t.Fatal(err)
	}
	if string(j1) != string(j2) {
		t.Fatal("same seed + inputs produced different events")
	}
	if o1.Result != o2.Result || o1.HPA != o2.HPA || o1.HPB != o2.HPB {
		t.Fatal("same seed produced different outcome")
	}

	// A different seed should (overwhelmingly) produce a different log.
	o3 := Simulate(43, a, b, 3, 1)
	j3, _ := json.Marshal(o3)
	if string(j1) == string(j3) {
		t.Fatal("different seeds produced identical logs")
	}
}

func TestSimulateInvariants(t *testing.T) {
	a := combatant("a", 30, 2, 15, 10, true)
	b := combatant("b", 4, 3, 2, 1, false)
	o := Simulate(7, a, b, 10, 0)

	if o.Result != Win {
		t.Fatalf("overwhelming fighter should win, got %s", o.Result)
	}
	if o.HPB != 0 {
		t.Fatalf("loser HP should be 0, got %d", o.HPB)
	}
	// Events: dense seq, END last, EFFECT first (A has an effect item).
	for i, e := range o.Events {
		if e.Seq != i {
			t.Fatalf("event seq gap at %d: %d", i, e.Seq)
		}
	}
	if o.Events[0].Type != "EFFECT" {
		t.Fatalf("first event should be the effect proc, got %s", o.Events[0].Type)
	}
	last := o.Events[len(o.Events)-1]
	if last.Type != "END" || last.Actor != "SYSTEM" || last.Data["label"] != Win {
		t.Fatalf("bad END event: %+v", last)
	}
}

func TestSimulateMirrorMatch(t *testing.T) {
	a := combatant("a", 8, 8, 8, 8, false)
	b := combatant("b", 8, 8, 8, 8, false)
	o := Simulate(99, a, b, 0, 0)
	switch o.Result {
	case Win, Loss, Draw:
	default:
		t.Fatalf("invalid result %q", o.Result)
	}
	// 30 rounds max: a few events per round plus overhead events.
	if len(o.Events) > MaxRounds*10+10 {
		t.Fatalf("event log too long: %d", len(o.Events))
	}
}

func TestSimulateSpeedInitiative(t *testing.T) {
	// A is much faster and kills in one hit: B never acts.
	a := combatant("a", 500, 1, 20, 0, false)
	b := combatant("b", 1, 1, 1, 0, false)
	o := Simulate(1, a, b, 0, 0)
	if o.Result != Win {
		t.Fatalf("got %s", o.Result)
	}
	for _, e := range o.Events {
		if e.Actor == "OPPONENT" && (e.Type == "ATTACK" || e.Type == "DAMAGE") {
			t.Fatal("slower opponent acted despite first-strike kill")
		}
	}
}

func TestPrepPowerBonus(t *testing.T) {
	if got := PrepPowerBonus(4); got != 2 {
		t.Fatalf("PrepPowerBonus(4) = %d, want 2", got)
	}
	if got := PrepPowerBonus(100); got != 5 {
		t.Fatalf("PrepPowerBonus(100) = %d, want 5 (cap)", got)
	}
	if got := PrepPowerBonus(0); got != 0 {
		t.Fatalf("PrepPowerBonus(0) = %d", got)
	}
}

func TestExplain(t *testing.T) {
	a := combatant("a", 10, 2, 12, 5, false)
	b := combatant("b", 20, 9, 6, 5, false)
	o := Simulate(5, a, b, 0, 0)
	exps, rec := Explain(a, b, o)
	if len(exps) == 0 {
		t.Fatal("no explanations produced")
	}
	if exps[0] != "Your speed advantage granted first strike every round" {
		t.Fatalf("unexpected first explanation: %q", exps[0])
	}
	if o.Result == Loss && rec == nil {
		t.Fatal("loss without recommendation")
	}
}

func TestSeedStable(t *testing.T) {
	if Seed("fight-1", ConfigVersion) != Seed("fight-1", ConfigVersion) {
		t.Fatal("Seed not stable")
	}
	if Seed("fight-1", ConfigVersion) == Seed("fight-2", ConfigVersion) {
		t.Fatal("different fight ids produced the same seed")
	}
}

// --- v1.1 engine tests ---

func TestSimulateV11Deterministic(t *testing.T) {
	a := combatant("a", 12, 8, 9, 7, true)
	a.Stance = StanceAggressive
	b := combatant("b", 11, 9, 8, 6, false)
	b.Stance = StanceDefensive

	o1 := Simulate(1234, a, b, 3, 1)
	o2 := Simulate(1234, a, b, 3, 1)
	j1, _ := json.Marshal(o1)
	j2, _ := json.Marshal(o2)
	if string(j1) != string(j2) {
		t.Fatal("v1.1: same seed produced different events")
	}
	o3 := Simulate(1235, a, b, 3, 1)
	j3, _ := json.Marshal(o3)
	if string(j1) == string(j3) {
		t.Fatal("v1.1: different seeds produced identical logs")
	}
}

func TestSimulateV11Stances(t *testing.T) {
	// Aggressive vs Defensive over many seeds: both win sometimes.
	aggressive := combatant("agg", 12, 8, 9, 7, false)
	aggressive.Stance = StanceAggressive
	defensive := combatant("def", 12, 8, 9, 7, false)
	defensive.Stance = StanceDefensive

	aggWins, defWins := 0, 0
	for seed := int64(0); seed < 100; seed++ {
		o := Simulate(seed, aggressive, defensive, 0, 0)
		switch o.Result {
		case Win:
			aggWins++
		case Loss:
			defWins++
		}
	}
	t.Logf("aggressive wins=%d defensive wins=%d", aggWins, defWins)
	if aggWins < 25 || defWins < 25 {
		t.Fatalf("stances should be interactive: agg=%d def=%d", aggWins, defWins)
	}
}

func TestSimulateV11EnergyEconomy(t *testing.T) {
	// A strong fighter vs a weak tank: fight should end with bounded events
	// and energy costs should never exceed available energy.
	a := combatant("a", 20, 3, 10, 5, true)
	b := combatant("b", 6, 6, 4, 2, false)
	o := Simulate(555, a, b, 2, 0)

	for _, e := range o.Events {
		if cost, ok := e.Data["energyCost"].(int); ok && cost < 0 {
			t.Fatalf("negative energy cost: %v", cost)
		}
		for _, key := range []string{"playerEnergy", "opponentEnergy"} {
			if energy, ok := e.Data[key].(int); ok && (energy < 0 || energy > MaxEnergy) {
				t.Fatalf("%s out of range in event %d: %d", key, e.Seq, energy)
			}
		}
	}
	if o.HPA <= 0 && o.HPB <= 0 {
		t.Fatal("double KO is possible but unexpected here")
	}
}

func TestV11LoadoutResolution(t *testing.T) {
	build := combatant("tank", 6, 14, 5, 8, false)
	if got := StanceForTactic("", build); got != StanceDefensive {
		t.Fatalf("automatic stance = %q, want DEFENSIVE", got)
	}
	if got := StanceForTactic("Slipstream Feint", build); got != StanceAggressive {
		t.Fatalf("tactic stance = %q, want AGGRESSIVE", got)
	}
	if got := SynergyForEquipment([]string{"Ice Lantern", "Frost Helm"}); got != "FROST" {
		t.Fatalf("synergy = %q, want FROST", got)
	}
	if got := SynergyForEquipment([]string{"Frost Helm"}); got != "" {
		t.Fatalf("partial equipment unexpectedly activated %q", got)
	}
}

func TestV11BlockCanParryAndGrantShield(t *testing.T) {
	aggressor := combatant("agg", 14, 7, 10, 6, false)
	aggressor.Stance = StanceAggressive
	defender := combatant("def", 10, 10, 8, 12, false)
	defender.Stance = StanceDefensive

	sawParry, sawShield := false, false
	for seed := int64(0); seed < 100 && (!sawParry || !sawShield); seed++ {
		for _, event := range Simulate(seed, aggressor, defender, 0, 0).Events {
			if event.Type == "COUNTER" && event.Data["label"] == "block parry" {
				sawParry = true
			}
			if event.Type == "SHIELD" {
				sawShield = true
			}
		}
	}
	if !sawParry || !sawShield {
		t.Fatalf("block mechanics not observed: parry=%v shield=%v", sawParry, sawShield)
	}
}

func TestSimulateV11StatusEffects(t *testing.T) {
	// Force synergy + effect procs: ensure new event types appear over many runs.
	iceA := combatant("ice", 10, 8, 10, 6, true)
	iceA.Synergy = "FROST"
	plain := combatant("plain", 10, 8, 10, 6, false)

	sawFreeze, sawBleed, sawRage := false, false, false
	for seed := int64(0); seed < 50; seed++ {
		o := Simulate(seed, iceA, plain, 0, 0)
		for _, e := range o.Events {
			switch e.Type {
			case "FREEZE":
				sawFreeze = true
			case "BLEED":
				sawBleed = true
			case "RAGE":
				sawRage = true
			}
		}
	}
	if !sawFreeze {
		t.Fatal("FROST synergy never froze anyone in 50 runs")
	}
	if !sawBleed {
		t.Fatal("item effect never applied bleed in 50 runs")
	}
	if !sawRage {
		t.Fatal("rage never triggered in 50 runs")
	}
}
