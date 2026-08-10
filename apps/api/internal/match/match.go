// Package match implements deterministic nightly matchmaking and the Elo
// rating math. Pure functions: same pool -> same pairs.
package match

import (
	"math"
	"sort"
)

// Pairing constraints (ConfigVersion v1.0.0 of the night cycle).
const (
	// MaxCombatRatingGap: pairs are rejected when the CR difference
	// exceeds this fraction of the lower combat rating.
	MaxCombatRatingGap = 0.40
	MaxLevelDiff       = 3
	RecentNights       = 3 // avoid rematches from the last N nights

	EloK = 32
)

// Candidate is one locked player eligible for pairing.
type Candidate struct {
	UserID       string
	MMR          int
	CombatRating int
	Level        int
}

// Pairing is a matched fight; A and B are stable positions (not sides).
type Pairing struct {
	A Candidate
	B Candidate
}

// compatible reports whether two candidates may fight.
func compatible(a, b Candidate, recentOpponents map[string]map[string]bool) bool {
	lo, hi := a.CombatRating, b.CombatRating
	if lo > hi {
		lo, hi = hi, lo
	}
	if hi-lo > 0 && float64(hi-lo) > MaxCombatRatingGap*float64(lo) && lo > 0 {
		return false
	}
	if diff := a.Level - b.Level; diff > MaxLevelDiff || diff < -MaxLevelDiff {
		return false
	}
	if recentOpponents[a.UserID][b.UserID] {
		return false
	}
	return true
}

// Pair greedily pairs a pool of candidates. The pool is sorted by MMR
// (ties by user id) and each candidate is matched with the nearest
// compatible candidate after it. Unmatched leftovers are returned for
// stake refunds. Deterministic: same input -> same pairs.
func Pair(pool []Candidate, recentOpponents map[string]map[string]bool) (pairs []Pairing, unmatched []Candidate) {
	sorted := make([]Candidate, len(pool))
	copy(sorted, pool)
	sort.Slice(sorted, func(i, j int) bool {
		if sorted[i].MMR != sorted[j].MMR {
			return sorted[i].MMR < sorted[j].MMR
		}
		return sorted[i].UserID < sorted[j].UserID
	})

	matched := make([]bool, len(sorted))
	for i := 0; i < len(sorted); i++ {
		if matched[i] {
			continue
		}
		found := false
		for j := i + 1; j < len(sorted); j++ {
			if matched[j] {
				continue
			}
			if compatible(sorted[i], sorted[j], recentOpponents) {
				pairs = append(pairs, Pairing{A: sorted[i], B: sorted[j]})
				matched[i], matched[j] = true, true
				found = true
				break
			}
		}
		if !found {
			matched[i] = true
			unmatched = append(unmatched, sorted[i])
		}
	}
	return pairs, unmatched
}

// EloDelta computes the rating change for a player with rating `self`
// against `opponent`; score is 1.0 win, 0.5 draw, 0.0 loss.
func EloDelta(self, opponent int, score float64) int {
	expected := 1.0 / (1.0 + math.Pow(10, float64(opponent-self)/400.0))
	return int(math.Round(EloK * (score - expected)))
}
