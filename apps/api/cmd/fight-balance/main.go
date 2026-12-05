// Command fight-balance prints balance tables for the v2 fight engine.
// Usage: go run ./cmd/fight-balance [-n fights per pairing]
package main

import (
	"flag"
	"fmt"
	"sort"

	"pengu/internal/fight"
)

func main() {
	n := flag.Int("n", 200, "fights per pairing")
	flag.Parse()
	plans := fight.AllPlans()
	names := make([]string, 0, len(fight.Archetypes))
	for k := range fight.Archetypes {
		names = append(names, k)
	}
	sort.Strings(names)

	fmt.Println("== archetype vs archetype (all 27x27 plans, finisher OPPONENT_HP_BELOW_30) ==")
	var draws, ex, fights, judges float64
	for _, x := range names {
		fmt.Printf("%-10s", x)
		for _, y := range names {
			var tot fight.Tally
			for i, pa := range plans {
				for j, pb := range plans {
					if (i+j)%9 != 0 { // sample 1/9 of plan pairs
						continue
					}
					t := fight.Run(fight.ArchetypeBuild(x, pa, fight.TriggerOpponentLow), fight.ArchetypeBuild(y, pb, fight.TriggerOpponentLow), *n/20+1, int64(i*1000+j))
					tot.Fights += t.Fights
					tot.WinsA += t.WinsA
					tot.Draws += t.Draws
					tot.Exchanges += t.Exchanges
					tot.Judges += t.Judges
				}
			}
			draws += float64(tot.Draws)
			ex += float64(tot.Exchanges)
			fights += float64(tot.Fights)
			judges += float64(tot.Judges)
			fmt.Printf(" %s=%4.1f%%", y[:4], 100*tot.WinRateA())
		}
		fmt.Println()
	}
	fmt.Printf("draws %.2f%%  judges %.1f%%  avg exchanges %.1f\n\n", 100*draws/fights, 100*judges/fights, ex/fights)

	fmt.Println("== card edge: balanced mirror, A wins k phases ==")
	edge := map[int]*fight.Tally{}
	for _, pa := range plans {
		for _, pb := range plans {
			k := 0
			for i := 0; i < 3; i++ {
				if fight.Beats(pa[i], pb[i]) {
					k++
				}
				if fight.Beats(pb[i], pa[i]) {
					k--
				}
			}
			t := fight.Run(fight.ArchetypeBuild("balanced", pa, fight.TriggerOpponentLow), fight.ArchetypeBuild("balanced", pb, fight.TriggerOpponentLow), *n/20+1, int64(len(pa)))
			if edge[k] == nil {
				edge[k] = &fight.Tally{}
			}
			edge[k].Fights += t.Fights
			edge[k].WinsA += t.WinsA
			edge[k].Draws += t.Draws
		}
	}
	for k := -3; k <= 3; k++ {
		if e := edge[k]; e != nil {
			fmt.Printf("net phases %+d: %.1f%%\n", k, 100*e.WinRateA())
		}
	}

	fmt.Println("\n== perk value: balanced+perk vs balanced, same plan GFR ==")
	plan := [3]fight.Card{fight.CardGuard, fight.CardFeint, fight.CardRush}
	base := fight.ArchetypeBuild("balanced", plan, fight.TriggerOpponentLow)
	for _, p := range fight.Perks {
		a := base
		a.Perks = []fight.Perk{p}
		var tot fight.Tally
		for _, pb := range plans {
			b := base
			b.Plan = pb
			a2 := a
			a2.Plan = pb
			t := fight.Run(a2, b, *n/4+1, 99)
			tot.Fights += t.Fights
			tot.WinsA += t.WinsA
			tot.Draws += t.Draws
		}
		fmt.Printf("%-13s %.1f%%\n", p, 100*tot.WinRateA())
	}

	fmt.Println("\n== finisher triggers vs OPPONENT_HP_BELOW_30 (balanced mirror) ==")
	for _, tr := range fight.Triggers {
		var tot fight.Tally
		for _, pa := range plans {
			a := fight.ArchetypeBuild("balanced", pa, tr)
			b := fight.ArchetypeBuild("balanced", pa, fight.TriggerOpponentLow)
			t := fight.Run(a, b, *n/4+1, 5)
			tot.Fights += t.Fights
			tot.WinsA += t.WinsA
			tot.Draws += t.Draws
		}
		fmt.Printf("%-22s %.1f%%\n", tr, 100*tot.WinRateA())
	}
}
