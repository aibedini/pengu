// Command fight-balance runs deterministic, offline balance simulations.
// It never reads production data and is safe to run before changing mechanics.
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"sort"

	"pengu/internal/fight"
)

type matchupReport struct {
	A                  fight.Stance `json:"stanceA"`
	B                  fight.Stance `json:"stanceB"`
	Fights             int          `json:"fights"`
	WinsA              int          `json:"winsA"`
	WinsB              int          `json:"winsB"`
	Draws              int          `json:"draws"`
	AverageRounds      float64      `json:"averageRounds"`
	P95Rounds          int          `json:"p95Rounds"`
	MaxRoundRate       float64      `json:"maxRoundRate"`
	FirstActionWinRate float64      `json:"firstActionWinRate"`
	EnergyCapRate      float64      `json:"energyCapRate"`
	LowEnergyRate      float64      `json:"lowEnergyRate"`
}

type report struct {
	ConfigVersion string          `json:"configVersion"`
	Seeds         int             `json:"seeds"`
	Matchups      []matchupReport `json:"matchups"`
	StatusEffects statusReport    `json:"statusEffects"`
}

type statusReport struct {
	Fights             int     `json:"fights"`
	AttackerWinRate    float64 `json:"attackerWinRate"`
	FreezeRate         float64 `json:"freezeRate"`
	BleedRate          float64 `json:"bleedRate"`
	FreezeAndBleedRate float64 `json:"freezeAndBleedRate"`
}

func main() {
	seeds := flag.Int("seeds", 10_000, "number of deterministic seeds per stance matchup")
	flag.Parse()
	if *seeds < 1 {
		fmt.Fprintln(os.Stderr, "seeds must be positive")
		os.Exit(2)
	}

	stances := []fight.Stance{fight.StanceAggressive, fight.StanceBalanced, fight.StanceDefensive}
	out := report{ConfigVersion: fight.ConfigVersion, Seeds: *seeds}
	for _, a := range stances {
		for _, b := range stances {
			out.Matchups = append(out.Matchups, simulate(a, b, *seeds))
		}
	}
	out.StatusEffects = simulateStatusEffects(*seeds)

	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	if err := enc.Encode(out); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func simulateStatusEffects(seeds int) statusReport {
	a := fight.Combatant{
		UserID: "status-attacker", Power: 12, Guard: 8, Speed: 9, Tactics: 7,
		Stance: fight.StanceBalanced, Synergy: "FROST",
		Mechanics: []fight.Mechanic{fight.MechanicBleedOnHit},
	}
	b := fight.Combatant{UserID: "plain-defender", Power: 12, Guard: 8, Speed: 9, Tactics: 7, Stance: fight.StanceBalanced}
	r := statusReport{Fights: seeds}
	wins, freezes, bleeds, overlaps := 0, 0, 0, 0
	for seed := 0; seed < seeds; seed++ {
		o := fight.Simulate(int64(seed), a, b, 0, 0)
		if o.Result == fight.Win {
			wins++
		}
		freeze, bleed := false, false
		for _, event := range o.Events {
			freeze = freeze || event.Type == "FREEZE"
			bleed = bleed || event.Type == "BLEED"
		}
		if freeze {
			freezes++
		}
		if bleed {
			bleeds++
		}
		if freeze && bleed {
			overlaps++
		}
	}
	r.AttackerWinRate = float64(wins) / float64(seeds)
	r.FreezeRate = float64(freezes) / float64(seeds)
	r.BleedRate = float64(bleeds) / float64(seeds)
	r.FreezeAndBleedRate = float64(overlaps) / float64(seeds)
	return r
}

func simulate(stanceA, stanceB fight.Stance, seeds int) matchupReport {
	a := fight.Combatant{UserID: "a", Power: 12, Guard: 8, Speed: 9, Tactics: 7, Stance: stanceA}
	b := fight.Combatant{UserID: "b", Power: 12, Guard: 8, Speed: 9, Tactics: 7, Stance: stanceB}
	r := matchupReport{A: stanceA, B: stanceB, Fights: seeds}
	rounds := make([]int, 0, seeds)
	firstActionWins, fightsWithFirstAction := 0, 0
	energyCapSamples, lowEnergySamples, energySamples := 0, 0, 0

	for seed := 0; seed < seeds; seed++ {
		o := fight.Simulate(int64(seed), a, b, 0, 0)
		switch o.Result {
		case fight.Win:
			r.WinsA++
		case fight.Loss:
			r.WinsB++
		default:
			r.Draws++
		}

		roundCount, firstActor := 0, ""
		energyA, energyB := fight.StartEnergy, fight.StartEnergy
		for _, event := range o.Events {
			if event.Type == "ROUND" {
				if roundCount > 0 {
					energyA = min(energyA+fight.EnergyRegen, fight.MaxEnergy)
					energyB = min(energyB+fight.EnergyRegen, fight.MaxEnergy)
				}
				roundCount++
				for _, energy := range []int{energyA, energyB} {
					energySamples++
					if energy >= fight.MaxEnergy {
						energyCapSamples++
					}
					if energy < fight.EnergyHeavy {
						lowEnergySamples++
					}
				}
			}
			if firstActor == "" && isMove(event.Type) {
				firstActor = event.Actor
			}
			if cost, ok := event.Data["energyCost"].(int); ok && isMove(event.Type) {
				if event.Actor == "PLAYER" {
					energyA -= cost
				} else if event.Actor == "OPPONENT" {
					energyB -= cost
				}
			}
		}
		if firstActor != "" {
			fightsWithFirstAction++
			if (firstActor == "PLAYER" && o.Result == fight.Win) || (firstActor == "OPPONENT" && o.Result == fight.Loss) {
				firstActionWins++
			}
		}
		rounds = append(rounds, roundCount)
		if roundCount == fight.MaxRounds {
			r.MaxRoundRate++
		}
		r.AverageRounds += float64(roundCount)
	}

	sort.Ints(rounds)
	r.AverageRounds /= float64(seeds)
	r.P95Rounds = rounds[(len(rounds)*95-1)/100]
	r.MaxRoundRate /= float64(seeds)
	if fightsWithFirstAction > 0 {
		r.FirstActionWinRate = float64(firstActionWins) / float64(fightsWithFirstAction)
	}
	if energySamples > 0 {
		r.EnergyCapRate = float64(energyCapSamples) / float64(energySamples)
		r.LowEnergyRate = float64(lowEnergySamples) / float64(energySamples)
	}
	return r
}

func isMove(eventType string) bool {
	switch eventType {
	case "QUICK_ATTACK", "HEAVY_ATTACK", "BLOCK", "DODGE", "COUNTER", "SPECIAL", "STUN":
		return true
	default:
		return false
	}
}
