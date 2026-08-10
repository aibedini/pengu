package night

import (
	"testing"

	"pengu/internal/fight"
	"pengu/internal/store"
)

func TestCombatantForFightResolvesLoadoutMechanics(t *testing.T) {
	cs := store.CombatStats{
		UserID: "player-1", Power: 8, Guard: 14, Speed: 5, Tactics: 9,
		TacticItemName:    "Slipstream Feint",
		EquippedItemNames: []string{"Frost Helm", "Ice Lantern", "Slipstream Feint"},
	}

	got := combatantForFight(cs)
	if got.Stance != fight.StanceAggressive {
		t.Fatalf("tactic stance = %q, want %q", got.Stance, fight.StanceAggressive)
	}
	if got.Synergy != "FROST" {
		t.Fatalf("synergy = %q, want FROST", got.Synergy)
	}

	cs.TacticItemName = ""
	got = combatantForFight(cs)
	if got.Stance != fight.StanceDefensive {
		t.Fatalf("build stance = %q, want %q", got.Stance, fight.StanceDefensive)
	}
}
