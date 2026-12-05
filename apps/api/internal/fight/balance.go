package fight

// Tally is the result of many simulated fights between two builds.
type Tally struct {
	Fights    int
	WinsA     int
	Draws     int
	Exchanges int
	Judges    int
}

// WinRateA counts a draw as half a win.
func (t Tally) WinRateA() float64 {
	if t.Fights == 0 {
		return 0
	}
	return (float64(t.WinsA) + float64(t.Draws)/2) / float64(t.Fights)
}

// DrawRate is the share of fights that ended level.
func (t Tally) DrawRate() float64 { return float64(t.Draws) / float64(max(t.Fights, 1)) }

// AvgExchanges is the mean fight length.
func (t Tally) AvgExchanges() float64 { return float64(t.Exchanges) / float64(max(t.Fights, 1)) }

// Run simulates n fights of a against b with seeds base..base+n-1. It is the
// balance harness used by cmd/fight-balance and the balance tests.
func Run(a, b Build, n int, base int64) Tally {
	t := Tally{Fights: n}
	for i := 0; i < n; i++ {
		o := Simulate(base+int64(i)*7919, a, b)
		switch o.Result {
		case Win:
			t.WinsA++
		case Draw:
			t.Draws++
		}
		t.Exchanges += o.Exchanges
		if o.ByJudges {
			t.Judges++
		}
	}
	return t
}

// Archetypes are reference stat spreads for balance checks.
var Archetypes = map[string][4]int{ // power, guard, speed, tactics
	"balanced":  {10, 10, 10, 10},
	"bruiser":   {18, 10, 6, 6},
	"tank":      {8, 18, 6, 8},
	"speedster": {8, 6, 16, 10},
	"trickster": {8, 6, 8, 18},
	"glass":     {18, 4, 9, 9},
}

// ArchetypeBuild builds an archetype with the given plan and no perks.
func ArchetypeBuild(name string, plan [3]Card, finisher Trigger) Build {
	s := Archetypes[name]
	return Build{UserID: name, Power: s[0], Guard: s[1], Speed: s[2], Tactics: s[3], Plan: plan, Finisher: finisher, Perks: []Perk{}}
}

// AllPlans lists all 27 card plans.
func AllPlans() [][3]Card {
	out := [][3]Card{}
	for _, x := range Cards {
		for _, y := range Cards {
			for _, z := range Cards {
				out = append(out, [3]Card{x, y, z})
			}
		}
	}
	return out
}
