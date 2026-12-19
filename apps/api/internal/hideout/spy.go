package hideout

import (
	"errors"
	"time"
)

// Spy missions («مأموریت جاسوسی»). Every mission sends lookouts to a rival
// hideout; the harder the mission, the more lookouts it needs and the
// lower the odds. A caught team is lost and the target is told.
//
//   - scout:    goods, crew and defence (the old scouting trip).
//   - deep:     also every building level and the research list.
//   - sabotage: cuts the target's defence by SabotageDefenseCut% for
//     SabotageFor; needs a radio room. The target is told at once either
//     way, so nobody is hit by surprise twice.

type SpyMission struct {
	Key       string `json:"key"`
	Fish      int64  `json:"fish"`
	Lookouts  int    `json:"lookouts"`  // lookouts needed to go
	OddsPct   int    `json:"oddsPct"`   // share of spy power that counts
	RadioRoom int    `json:"radioRoom"` // radio room level needed
	Lost      int    `json:"lost"`      // lookouts lost when caught
}

const (
	MissionScout    = "scout"
	MissionDeep     = "deep"
	MissionSabotage = "sabotage"

	SabotageDefenseCut = 15
	SabotageFor        = time.Hour
)

var SpyMissions = []SpyMission{
	{Key: MissionScout, Fish: ScoutFish, Lookouts: 1, OddsPct: 100, Lost: 1},
	{Key: MissionDeep, Fish: 50, Lookouts: 3, OddsPct: 80, Lost: 1},
	{Key: MissionSabotage, Fish: 80, Lookouts: 5, OddsPct: 60, RadioRoom: 1, Lost: 2},
}

var (
	ErrUnknownMission = errors.New("hideout: unknown spy mission")
	ErrNeedsRadioRoom = errors.New("hideout: this mission needs a radio room")
)

func missionOf(key string) (SpyMission, bool) {
	if key == "" {
		key = MissionScout
	}
	for _, m := range SpyMissions {
		if m.Key == key {
			return m, true
		}
	}
	return SpyMission{}, false
}

// SpyChance is the odds of a mission: my weighted spy power against theirs.
func SpyChance(m SpyMission, mine, theirs int) float64 {
	p := float64(mine+1) * float64(m.OddsPct) / 100
	return p / (p + float64(theirs))
}
