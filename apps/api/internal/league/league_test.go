package league

import "testing"

func TestSeasonOf(t *testing.T) {
	cases := map[string]int{"2026-12-01": 1, "2026-12-07": 1, "2027-01-03": 1, "2027-01-04": 2, "2027-01-31": 2, "2027-02-01": 3}
	for night, want := range cases {
		if got := SeasonOf(night); got != want {
			t.Errorf("SeasonOf(%s) = %d, want %d", night, got, want)
		}
	}
	first, last := SeasonBounds(2)
	if first.Format("2006-01-02") != "2027-01-04" || last.Format("2006-01-02") != "2027-01-31" {
		t.Fatalf("bounds %v %v", first, last)
	}
}

func TestPlace(t *testing.T) {
	cases := []struct {
		points, rank int
		league       string
		div          int
	}{
		{0, 0, Street, 3}, {99, 0, Street, 3}, {100, 0, Street, 2}, {250, 0, Street, 1},
		{300, 0, Alley, 3}, {650, 0, District, 3}, {1500, 0, City, 1}, {950, 0, City, 3},
		{1200, 5, Godfather, 0}, {1200, 101, City, 1},
	}
	for _, c := range cases {
		p := Place(c.points, c.rank)
		if p.League != c.league || p.Division != c.div {
			t.Errorf("Place(%d,%d) = %+v, want %s %d", c.points, c.rank, p, c.league, c.div)
		}
	}
}
