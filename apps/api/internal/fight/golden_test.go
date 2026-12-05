package fight

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"testing"
)

// goldenOutcomes is the hash of 200 fixed fights. It pins the engine: the
// same inputs must give the same fights on every platform, including the
// WebAssembly build players use to check results
// (GOOS=js GOARCH=wasm go test ./internal/fight/ -run Golden).
// If you change the mechanics on purpose, bump ConfigVersion and update
// this hash.
const goldenOutcomes = "cd7f59a4b92e2a09a17c086fb5d370e91055a86574797407a6e7d2cc276faf09"

var goldenPerks = []Perk{PerkIceBlade, PerkDeepCut, PerkWall, PerkSecondWind, PerkFirstStrike, PerkThickSkin, PerkHunter, PerkCoolHead, PerkRage}

func TestGoldenOutcomes(t *testing.T) {
	h := sha256.New()
	names := []string{"bruiser", "tank", "speedster", "trickster", "glass", "balanced"}
	plans := [][3]Card{{CardRush, CardFeint, CardGuard}, {CardGuard, CardGuard, CardRush}, {CardFeint, CardRush, CardFeint}}
	for i := 0; i < 200; i++ {
		a := ArchetypeBuild(names[i%len(names)], plans[i%len(plans)], TriggerOpponentLow)
		b := ArchetypeBuild(names[(i/5)%len(names)], plans[(i/3)%len(plans)], TriggerOpponentLow)
		a.Perks = []Perk{goldenPerks[i%len(goldenPerks)]}
		o := Simulate(int64(i)*0x5E3779B97F4A7C15+int64(i), a, b)
		ev, _ := json.Marshal(o.Events)
		fmt.Fprintf(h, "%s|%d|%d|%d|%s\n", o.Result, o.Exchanges, o.HPA, o.HPB, ev)
	}
	got := fmt.Sprintf("%x", h.Sum(nil))
	if got != goldenOutcomes {
		t.Fatalf("engine output changed: %s", got)
	}
}

// BenchmarkSimulate: one full fight (go test -bench Simulate ./internal/fight/).
func BenchmarkSimulate(b *testing.B) {
	x := ArchetypeBuild("bruiser", [3]Card{CardRush, CardFeint, CardGuard}, TriggerOpponentLow)
	y := ArchetypeBuild("tank", [3]Card{CardGuard, CardRush, CardFeint}, TriggerSelfLow)
	for i := 0; b.Loop(); i++ {
		Simulate(int64(i), x, y)
	}
}
