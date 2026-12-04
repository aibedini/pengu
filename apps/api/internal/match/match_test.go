package match

import (
	"testing"
)

func cand(id string, mmr, cr, level int) Candidate {
	return Candidate{UserID: id, MMR: mmr, CombatRating: cr, Level: level}
}

func TestPairAdjacentByMMR(t *testing.T) {
	pool := []Candidate{
		cand("a", 1000, 100, 5),
		cand("b", 1010, 105, 5),
		cand("c", 1200, 100, 5),
		cand("d", 1210, 100, 5),
	}
	pairs, unmatched := Pair(pool, nil)
	if len(pairs) != 2 || len(unmatched) != 0 {
		t.Fatalf("pairs=%v unmatched=%v", pairs, unmatched)
	}
	if pairs[0].A.UserID != "a" || pairs[0].B.UserID != "b" {
		t.Fatalf("first pair: %+v", pairs[0])
	}
	if pairs[1].A.UserID != "c" || pairs[1].B.UserID != "d" {
		t.Fatalf("second pair: %+v", pairs[1])
	}
}

func TestPairRejectsExtremeMismatch(t *testing.T) {
	// b has more than double the lower CR (> 40% gap).
	pool := []Candidate{
		cand("a", 1000, 100, 5),
		cand("b", 1001, 200, 5),
	}
	pairs, unmatched := Pair(pool, nil)
	if len(pairs) != 0 || len(unmatched) != 2 {
		t.Fatalf("mismatch should not pair: pairs=%v unmatched=%v", pairs, unmatched)
	}
}

func TestPairCRBoundary(t *testing.T) {
	// Exactly 40% of the lower CR is allowed.
	pool := []Candidate{
		cand("a", 1000, 100, 5),
		cand("b", 1001, 140, 5),
	}
	pairs, _ := Pair(pool, nil)
	if len(pairs) != 1 {
		t.Fatalf("40%% boundary should pair: %v", pairs)
	}
	// 141 > 100 * 1.4 -> rejected.
	pool[1].CombatRating = 141
	pairs, unmatched := Pair(pool, nil)
	if len(pairs) != 0 || len(unmatched) != 2 {
		t.Fatalf("141 CR should reject: pairs=%v unmatched=%v", pairs, unmatched)
	}
}

func TestPairRejectsLevelGap(t *testing.T) {
	pool := []Candidate{
		cand("a", 1000, 100, 1),
		cand("b", 1001, 100, 5), // level diff 4 > 3
	}
	pairs, unmatched := Pair(pool, nil)
	if len(pairs) != 0 || len(unmatched) != 2 {
		t.Fatalf("level gap should not pair: pairs=%v unmatched=%v", pairs, unmatched)
	}
}

func TestPairSkipsToNextCandidate(t *testing.T) {
	// a cannot fight b (CR gap), but a can fight c.
	pool := []Candidate{
		cand("a", 1000, 100, 5),
		cand("b", 1001, 200, 5),
		cand("c", 1002, 110, 5),
	}
	pairs, unmatched := Pair(pool, nil)
	if len(pairs) != 1 || pairs[0].A.UserID != "a" || pairs[0].B.UserID != "c" {
		t.Fatalf("skip-to-next failed: pairs=%v", pairs)
	}
	if len(unmatched) != 1 || unmatched[0].UserID != "b" {
		t.Fatalf("b should be unmatched: %v", unmatched)
	}
}

func TestPairAvoidsRematch(t *testing.T) {
	pool := []Candidate{
		cand("a", 1000, 100, 5),
		cand("b", 1001, 100, 5),
		cand("c", 1002, 100, 5),
		cand("d", 1003, 100, 5),
	}
	recent := map[string]map[string]bool{"a": {"b": true}, "b": {"a": true}}
	pairs, unmatched := Pair(pool, recent)
	if len(unmatched) != 0 {
		t.Fatalf("unexpected unmatched: %v", unmatched)
	}
	for _, p := range pairs {
		if (p.A.UserID == "a" && p.B.UserID == "b") || (p.A.UserID == "b" && p.B.UserID == "a") {
			t.Fatalf("rematch not avoided: %+v", p)
		}
	}
}

func TestPairOddPool(t *testing.T) {
	pool := []Candidate{
		cand("a", 1000, 100, 5),
		cand("b", 1001, 100, 5),
		cand("c", 1002, 100, 5),
	}
	pairs, unmatched := Pair(pool, nil)
	if len(pairs) != 1 || len(unmatched) != 1 {
		t.Fatalf("odd pool: pairs=%v unmatched=%v", pairs, unmatched)
	}
}

func TestPairDeterministic(t *testing.T) {
	pool := []Candidate{
		cand("d", 1003, 100, 5),
		cand("b", 1001, 100, 5),
		cand("a", 1000, 100, 5),
		cand("c", 1002, 100, 5),
	}
	p1, _ := Pair(pool, nil)
	p2, _ := Pair(pool, nil)
	if len(p1) != len(p2) {
		t.Fatal("non-deterministic pair count")
	}
	for i := range p1 {
		if p1[i] != p2[i] {
			t.Fatalf("non-deterministic pairs: %v vs %v", p1, p2)
		}
	}
}

func TestEloDelta(t *testing.T) {
	if got := EloDelta(1000, 1000, 1.0); got != 16 {
		t.Fatalf("even win: %d, want 16", got)
	}
	if got := EloDelta(1000, 1000, 0.0); got != -16 {
		t.Fatalf("even loss: %d, want -16", got)
	}
	if got := EloDelta(1000, 1000, 0.5); got != 0 {
		t.Fatalf("even draw: %d, want 0", got)
	}
	// Beating a much stronger opponent pays more than beating an even one.
	upset := EloDelta(1000, 1400, 1.0)
	expected := EloDelta(1000, 1000, 1.0)
	if upset <= expected {
		t.Fatalf("upset win %d should exceed even win %d", upset, expected)
	}
	// Zero-sum around even ratings.
	if EloDelta(1000, 1000, 1.0)+EloDelta(1000, 1000, 0.0) != 0 {
		t.Fatal("elo not zero-sum for even ratings")
	}
}

func TestPairPrefersRivalDistrict(t *testing.T) {
	pool := []Candidate{
		{UserID: "a", MMR: 1000, CombatRating: 100, Level: 1, Team: 1},
		{UserID: "b", MMR: 1001, CombatRating: 100, Level: 1, Team: 1},
		{UserID: "c", MMR: 1002, CombatRating: 100, Level: 1, Team: 2},
		{UserID: "d", MMR: 1003, CombatRating: 100, Level: 1, Team: 2},
	}
	pairs, unmatched := Pair(pool, nil)
	if len(unmatched) != 0 || len(pairs) != 2 {
		t.Fatalf("pairs=%v unmatched=%v", pairs, unmatched)
	}
	for _, p := range pairs {
		if p.A.Team == p.B.Team {
			t.Fatalf("teammates paired while rivals were available: %v", pairs)
		}
	}
}

func TestPairFallsBackToTeammate(t *testing.T) {
	pool := []Candidate{
		{UserID: "a", MMR: 1000, CombatRating: 100, Level: 1, Team: 1},
		{UserID: "b", MMR: 1001, CombatRating: 100, Level: 1, Team: 1},
	}
	pairs, _ := Pair(pool, nil)
	if len(pairs) != 1 {
		t.Fatalf("want teammates paired when no rival exists, got %v", pairs)
	}
}
