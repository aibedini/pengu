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
	// MaxRatingGap: hidden ratings further apart than this never fight.
	MaxRatingGap = 300
	// RivalWindow is how many compatible candidates (in MMR order) Pair
	// looks through for a rival-district opponent before settling for a
	// teammate.
	RivalWindow = 8

	EloK = 32
)

// Candidate is one locked player eligible for pairing.
type Candidate struct {
	UserID       string
	MMR          int
	CombatRating int
	Level        int
	// Team is the district the player fights for tonight (0 = none).
	// Pair prefers opponents from a rival district so turf wars are
	// decided between families, not inside one.
	Team int
	// Cluster groups accounts that look like one person (shared device,
	// wallet, network or referral chain). Same non-empty cluster never
	// fights: it would let one person move money between accounts.
	Cluster string
	// Practice marks a new player's stake-free night; practice fighters
	// only meet each other.
	Practice bool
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
	if gap := a.MMR - b.MMR; gap > MaxRatingGap || gap < -MaxRatingGap {
		return false
	}
	if a.Cluster != "" && a.Cluster == b.Cluster {
		return false
	}
	if a.Practice != b.Practice {
		return false
	}
	if recentOpponents[a.UserID][b.UserID] {
		return false
	}
	return true
}

// Compatible reports whether two candidates may fight under every fairness
// rule (nil recentOpponents skips the rematch rule).
func Compatible(a, b Candidate, recentOpponents map[string]map[string]bool) bool {
	return compatible(a, b, recentOpponents)
}

// rivals reports whether a and b fight for different districts.
func rivals(a, b Candidate) bool { return a.Team == 0 || b.Team == 0 || a.Team != b.Team }

// Pair greedily pairs a pool of candidates. The pool is sorted by MMR
// (ties by user id) and each candidate is matched with the nearest
// compatible candidate after it, preferring a rival district within
// RivalWindow. Unmatched leftovers are returned for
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
		first := -1 // nearest compatible candidate, any team
		seen := 0
		for j := i + 1; j < len(sorted) && seen < RivalWindow; j++ {
			if matched[j] || !compatible(sorted[i], sorted[j], recentOpponents) {
				continue
			}
			if first < 0 {
				first = j
			}
			seen++
			if rivals(sorted[i], sorted[j]) {
				first = j
				break
			}
		}
		if first < 0 {
			// Nothing compatible within the window: keep scanning the rest.
			for j := i + 1; j < len(sorted); j++ {
				if !matched[j] && compatible(sorted[i], sorted[j], recentOpponents) {
					first = j
					break
				}
			}
		}
		if first >= 0 {
			pairs = append(pairs, Pairing{A: sorted[i], B: sorted[first]})
			matched[i], matched[first] = true, true
			found = true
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
