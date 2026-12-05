package progress

import "testing"

func TestStreakWeek(t *testing.T) {
	w := StreakWeek(9)
	if len(w) != 7 || w[0].Day != 8 || w[6].Day != 14 {
		t.Fatalf("block for day 9 = %+v", w)
	}
	for _, d := range w {
		f, x := StreakReward(d.Day)
		if d.Fish != f || d.XP != x {
			t.Fatalf("day %d: %+v vs %d/%d", d.Day, d, f, x)
		}
	}
	if StreakWeek(0)[0].Day != 1 || StreakWeek(7)[6].Day != 7 {
		t.Fatal("first block wrong")
	}
}
