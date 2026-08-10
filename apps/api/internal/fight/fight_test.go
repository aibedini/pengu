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
	// 30 rounds max: 2 attacks per round plus overhead events.
	if len(o.Events) > MaxRounds*2*3+2 {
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
