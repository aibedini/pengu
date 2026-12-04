package progress

import "testing"

func TestLevelCurve(t *testing.T) {
	for xp, want := range map[int64]int{0: 1, 39: 1, 40: 2, 159: 2, 160: 3, 640: 5} {
		if got := LevelForXP(xp); got != want {
			t.Fatalf("LevelForXP(%d) = %d, want %d", xp, got, want)
		}
	}
	for l := 1; l < 40; l++ {
		if LevelForXP(XPForLevel(l)) != l || LevelForXP(XPForLevel(l+1)-1) != l {
			t.Fatalf("XPForLevel(%d) inconsistent", l)
		}
	}
}

func TestRankFor(t *testing.T) {
	r, next := RankFor(1)
	if r.Key != "associate" || next == nil || next.Key != "soldier" {
		t.Fatalf("level 1: %v %v", r, next)
	}
	if r, _ := RankFor(7); r.Key != "capo" {
		t.Fatalf("level 7: %v", r)
	}
	if r, next := RankFor(99); r.Key != "godfather" || next != nil {
		t.Fatalf("level 99: %v %v", r, next)
	}
}

func TestStreakReward(t *testing.T) {
	if f, x := StreakReward(1); f != 100 || x != 10 {
		t.Fatalf("day 1: %d %d", f, x)
	}
	if f, x := StreakReward(7); f != 400+300 || x != 50 {
		t.Fatalf("day 7: %d %d", f, x)
	}
	if f, _ := StreakReward(30); f != 400 {
		t.Fatalf("day 30: %d", f)
	}
}

func TestCatalogKeysEvaluated(t *testing.T) {
	got := earned(counters{})
	for _, a := range Catalog {
		if _, ok := got[a.Key]; !ok {
			t.Fatalf("achievement %s has no rule", a.Key)
		}
	}
}
