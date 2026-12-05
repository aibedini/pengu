package night

import (
	"testing"

	"pengu/internal/fight"
	"pengu/internal/store"
)

func TestCombatantForFightResolvesLoadoutMechanics(t *testing.T) {
	cs := store.CombatStats{
		UserID: "player-1", Power: 8, Guard: 14, Speed: 5, Tactics: 9,
		TacticItemCode:    "SLIPSTREAM_FEINT_V1",
		EquippedItemNames: []string{"Frost Helm", "Ice Lantern", "Slipstream Feint"},
		EquippedItemCodes: []string{"FROST_HELM_V1", "ICE_LANTERN_V1", "SLIPSTREAM_FEINT_V1"},
	}

	got := combatantForFight(cs)
	if got.Stance != fight.StanceAggressive {
		t.Fatalf("tactic stance = %q, want %q", got.Stance, fight.StanceAggressive)
	}
	if got.Synergy != "FROST" {
		t.Fatalf("synergy = %q, want FROST", got.Synergy)
	}
	if len(got.Mechanics) != 1 || got.Mechanics[0] != fight.MechanicFirstAttackUncounterable {
		t.Fatalf("mechanics = %v", got.Mechanics)
	}

	cs.TacticItemCode = ""
	got = combatantForFight(cs)
	if got.Stance != fight.StanceDefensive {
		t.Fatalf("build stance = %q, want %q", got.Stance, fight.StanceDefensive)
	}
}
