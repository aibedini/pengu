package fight

// AnalysisRuns is how many re-runs each "what if" gets.
const AnalysisRuns = 200

// WhatIf is the win rate a fighter would have had with one card changed.
type WhatIf struct {
	Phase   int     `json:"phase"` // 1..3
	Card    Card    `json:"card"`
	WinRate float64 `json:"winRate"`
	Delta   float64 `json:"delta"` // vs the plan actually played
}

// Analysis is the post-fight "what if" report for one side.
type Analysis struct {
	Runs     int      `json:"runs"`
	Baseline float64  `json:"baseline"` // win rate of the plan actually played
	WhatIfs  []WhatIf `json:"whatIfs"`  // every single-card change, best first
	Best     *WhatIf  `json:"best"`     // the biggest improvement, nil if none helps
}

// Analyze replays the fight AnalysisRuns times per plan with seeds derived
// from the fight seed: the plan actually played, then every plan that
// changes one card. Draws count as half a win. Deterministic.
func Analyze(seed int64, me, opp Build) Analysis {
	rate := func(b Build) float64 {
		score := 0.0
		for i := 0; i < AnalysisRuns; i++ {
			switch Simulate(seed+int64(i)*7919, b, opp).Result {
			case Win:
				score++
			case Draw:
				score += 0.5
			}
		}
		return score / AnalysisRuns
	}
	a := Analysis{Runs: AnalysisRuns, Baseline: rate(me), WhatIfs: []WhatIf{}}
	for phase := 0; phase < 3; phase++ {
		for _, c := range Cards {
			if c == me.Plan[phase] {
				continue
			}
			alt := me
			alt.Plan[phase] = c
			r := rate(alt)
			a.WhatIfs = append(a.WhatIfs, WhatIf{Phase: phase + 1, Card: c, WinRate: r, Delta: r - a.Baseline})
		}
	}
	// Best first; stable on ties by phase then card order above.
	for i := 1; i < len(a.WhatIfs); i++ {
		for j := i; j > 0 && a.WhatIfs[j].Delta > a.WhatIfs[j-1].Delta; j-- {
			a.WhatIfs[j], a.WhatIfs[j-1] = a.WhatIfs[j-1], a.WhatIfs[j]
		}
	}
	if len(a.WhatIfs) > 0 && a.WhatIfs[0].Delta > 0.02 {
		best := a.WhatIfs[0]
		a.Best = &best
	}
	return a
}
