package httpapi

import (
	"net/http"
	"time"
)

// Readiness values (contract HomeResponse).
const (
	ReadinessReady        = "READY"
	ReadinessNeedsCoins   = "NEEDS_COINS"
	ReadinessNeedsLoadout = "NEEDS_LOADOUT"
	ReadinessLocked       = "LOCKED"
)

type dailyPrepDTO struct {
	Completed     int `json:"completed"`
	Total         int `json:"total"`
	PrepPoints    int `json:"prepPoints"`
	PrepPointsCap int `json:"prepPointsCap"`
}

type homeResponse struct {
	Balances              balancesDTO  `json:"balances"`
	Stats                 statsDTO     `json:"stats"`
	Layers                []layerDTO   `json:"layers"`
	FightCountdownSeconds int64        `json:"fightCountdownSeconds"`
	Readiness             string       `json:"readiness"`
	DailyPrep             dailyPrepDTO `json:"dailyPrep"`
	MarketRefreshSeconds  int64        `json:"marketRefreshSeconds"`
	AdmissionStatus       string       `json:"admissionStatus"`
	// FakeMoneyMode is true while coins are test money (no real payments).
	// The UI must show it next to every coin balance.
	FakeMoneyMode bool `json:"fakeMoneyMode"`
}

// handleHome implements GET /api/v1/home.
func (s *Server) handleHome(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()

	// Every player gets a hideout (and so a district team) on their first
	// home visit, so they're enlisted in the next turf war.
	if err := s.hideout.Ensure(ctx, user.ID); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	penguin, err := s.buildPenguinResponse(r, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	balances, err := s.ledger.Balances(ctx, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	admission, err := s.store.GetAdmission(ctx, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	day := s.gameToday()
	states, err := s.store.ListTaskStates(ctx, user.ID, day)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	prep, err := s.store.TodayPrepPoints(ctx, user.ID, day)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	completed := 0
	for _, ts := range states {
		if ts.Completed {
			completed++
		}
	}

	// Countdowns in game time.
	loc := s.gameTimezone()
	local := time.Now().In(loc)
	midnight := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, loc)
	fightH, fightM, err := parseHHMM(s.cfg.FightTime)
	if err != nil {
		fightH, fightM = 0, 0
	}
	fightAt := midnight.Add(time.Duration(fightH)*time.Hour + time.Duration(fightM)*time.Minute)
	if !local.Before(fightAt) {
		fightAt = fightAt.AddDate(0, 0, 1)
	}
	nextMidnight := midnight.AddDate(0, 0, 1)

	// Readiness: locked window first, then coins, then loadout.
	readiness := ReadinessReady
	hasEquipped := false
	for _, l := range penguin.Layers {
		if l.ItemName != nil {
			hasEquipped = true
			break
		}
	}
	switch {
	case penguin.LoadoutLocked:
		readiness = ReadinessLocked
	case balances.CashCoins < s.cfg.FightStakeCoins:
		readiness = ReadinessNeedsCoins
	case !hasEquipped:
		readiness = ReadinessNeedsLoadout
	}

	writeJSON(w, http.StatusOK, homeResponse{
		Balances: balancesDTO{
			CashCoins:         balances.CashCoins,
			VoucherCoins:      balances.VoucherCoins,
			ReservedCashCoins: balances.ReservedCashCoins,
		},
		Stats:                 penguin.Stats,
		FakeMoneyMode:         s.cfg.FakeMoneyMode,
		Layers:                penguin.Layers,
		FightCountdownSeconds: int64(fightAt.Sub(local).Seconds()),
		Readiness:             readiness,
		DailyPrep: dailyPrepDTO{
			Completed:     completed,
			Total:         len(states),
			PrepPoints:    prep,
			PrepPointsCap: prepPointsCap,
		},
		MarketRefreshSeconds: int64(nextMidnight.Sub(local).Seconds()),
		AdmissionStatus:      admission.Status,
	})
}
