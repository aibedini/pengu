// Package league holds the visible ladder: 28-night seasons and leagues
// by points. Pure functions; the hidden Glicko-2 rating is in match.
package league

import (
	"time"
)

// SeasonNights is the length of a season.
const SeasonNights = 28

// GodfatherSeats is how many top CITY fighters hold the GODFATHER league.
const GodfatherSeats = 100

// epoch is the first night of season 1 (game time, a Monday).
var epoch = time.Date(2026, 12, 7, 0, 0, 0, 0, time.UTC)

// SeasonOf returns the season number (1-based) of a night YYYY-MM-DD.
func SeasonOf(night string) int {
	d, err := time.Parse("2006-01-02", night)
	if err != nil || d.Before(epoch) {
		return 1
	}
	return int(d.Sub(epoch).Hours()/24)/SeasonNights + 1
}

// SeasonBounds returns the first and last night of a season.
func SeasonBounds(season int) (first, last time.Time) {
	first = epoch.AddDate(0, 0, (season-1)*SeasonNights)
	return first, first.AddDate(0, 0, SeasonNights-1)
}

// Leagues from lowest to highest. GODFATHER is the top seats of CITY.
const (
	Street    = "STREET"
	Alley     = "ALLEY"
	District  = "DISTRICT"
	City      = "CITY"
	Godfather = "GODFATHER"
)

// LeaguePoints is the width of a league; each has three divisions.
const LeaguePoints = 300

// Placement is a fighter's league and division (3 lowest, 1 highest;
// 0 for GODFATHER).
type Placement struct {
	League       string `json:"league"`
	Division     int    `json:"division"`
	NextAt       int    `json:"nextAt"` // points for the next division (0 at the top)
	FloorAt      int    `json:"floorAt"`
	GodfatherCut bool   `json:"godfather"`
}

// Place maps points (and rank among CITY fighters, 1-based, 0 if not in
// CITY) to a placement.
func Place(points, cityRank int) Placement {
	tiers := []string{Street, Alley, District, City}
	idx := points / LeaguePoints
	if idx >= len(tiers) {
		idx = len(tiers) - 1
	}
	if tiers[idx] == City && cityRank > 0 && cityRank <= GodfatherSeats {
		return Placement{League: Godfather, FloorAt: idx * LeaguePoints, GodfatherCut: true}
	}
	within := points - idx*LeaguePoints
	div := 3 - within/100
	if div < 1 {
		div = 1
	}
	p := Placement{League: tiers[idx], Division: div, FloorAt: idx*LeaguePoints + (3-div)*100}
	if !(tiers[idx] == City && div == 1) {
		p.NextAt = p.FloorAt + 100
	}
	return p
}

// MinSeasonFights is how many night fights a season needs before it pays
// an end-of-season reward (stops "fight once, collect").
const MinSeasonFights = 5

// Reward is what a fighter gets when a season closes. Fish and XP only,
// never coins; the badge is cosmetic.
type Reward struct {
	Fish  int64  `json:"fish"`
	XP    int    `json:"xp"`
	Badge string `json:"badge"` // LEAGUE, or TOP10 for the ten best of the city
}

// rewardByLeague is the base reward per league.
var rewardByLeague = map[string]Reward{
	Street:    {Fish: 100, XP: 20},
	Alley:     {Fish: 250, XP: 40},
	District:  {Fish: 500, XP: 70},
	City:      {Fish: 1000, XP: 120},
	Godfather: {Fish: 2500, XP: 250},
}

// SeasonReward returns the end-of-season reward for a placement. Division
// 1 adds half again (division 2 a quarter), so climbing inside a league
// pays too; the city's top ten get a double reward and the TOP10 badge.
func SeasonReward(p Placement, rank, fights int) (Reward, bool) {
	if fights < MinSeasonFights {
		return Reward{}, false
	}
	r := rewardByLeague[p.League]
	r.Badge = p.League
	switch p.Division {
	case 1:
		r.Fish, r.XP = r.Fish*3/2, r.XP*3/2
	case 2:
		r.Fish, r.XP = r.Fish*5/4, r.XP*5/4
	}
	if p.League == Godfather && rank >= 1 && rank <= 10 {
		r.Fish, r.XP, r.Badge = r.Fish*2, r.XP*2, "TOP10"
	}
	return r, true
}
