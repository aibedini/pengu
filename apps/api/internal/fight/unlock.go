package fight

import "errors"

// New fighters learn the plan step by step: they start with two cards
// (RUSH and GUARD) and one finisher, then unlock the rest by playing. New
// fighters only meet each other on their practice nights, so nobody with
// everything unlocked is ever matched against a half-locked plan for coins.
const (
	FeintStreetFights    = 2 // street fights to unlock FEINT
	FinisherStreetFights = 5 // street fights to unlock every finisher
	UnlockAllLevel       = 3 // from this level everything is open
	FinisherNightFights  = 1 // or one night fight
)

// Unlock keys.
const (
	UnlockFeint     = "FEINT"
	UnlockFinishers = "FINISHERS"
)

// ErrLocked: the build uses a card or finisher the player has not unlocked.
var ErrLocked = errors.New("card or finisher not unlocked yet")

// UnlockStep is one step of the ladder as the client shows it.
type UnlockStep struct {
	Key      string `json:"key"`
	Unlocked bool   `json:"unlocked"`
	Progress int    `json:"progress"` // street fights so far
	Target   int    `json:"target"`   // street fights needed
}

// Unlocks is what a fighter may use.
type Unlocks struct {
	Feint     bool
	Finishers bool
}

// UnlocksFor works out a fighter's unlocks from their level and fights.
func UnlocksFor(level, nightFights, streetFights int) (Unlocks, []UnlockStep) {
	all := level >= UnlockAllLevel
	u := Unlocks{
		Feint:     all || nightFights >= 1 || streetFights >= FeintStreetFights,
		Finishers: all || nightFights >= FinisherNightFights || streetFights >= FinisherStreetFights,
	}
	steps := []UnlockStep{
		{Key: UnlockFeint, Unlocked: u.Feint, Progress: min(streetFights, FeintStreetFights), Target: FeintStreetFights},
		{Key: UnlockFinishers, Unlocked: u.Finishers, Progress: min(streetFights, FinisherStreetFights), Target: FinisherStreetFights},
	}
	return u, steps
}

// Check reports ErrLocked when the build uses something still locked.
func (u Unlocks) Check(b Build) error {
	if !u.Feint {
		for _, c := range b.Plan {
			if c == CardFeint {
				return ErrLocked
			}
		}
	}
	if !u.Finishers && b.Finisher != TriggerOpponentLow {
		return ErrLocked
	}
	return nil
}

// Fit swaps anything locked for what the fighter has (FEINT becomes RUSH,
// any finisher becomes the starting one).
func (u Unlocks) Fit(b Build) Build {
	if !u.Feint {
		for i, c := range b.Plan {
			if c == CardFeint {
				b.Plan[i] = CardRush
			}
		}
	}
	if !u.Finishers {
		b.Finisher = TriggerOpponentLow
	}
	return b
}

// Newly returns the keys unlocked between two states.
func Newly(before, after Unlocks) []string {
	var out []string
	if after.Feint && !before.Feint {
		out = append(out, UnlockFeint)
	}
	if after.Finishers && !before.Finishers {
		out = append(out, UnlockFinishers)
	}
	return out
}
