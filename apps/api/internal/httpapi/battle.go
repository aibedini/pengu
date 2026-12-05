package httpapi

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"pengu/internal/store"
)

// Battle phases (contract BattleTodayResponse).
const (
	PhasePrep     = "PREP"
	PhasePlanning = "PLANNING" // opponents announced, builds still editable
	PhaseLocked   = "LOCKED"
	PhaseFighting = "FIGHTING"
	PhaseSettled  = "SETTLED"
)

type fightSummaryDTO struct {
	ID          string    `json:"id"`
	Result      string    `json:"result"`
	CoinsDelta  int64     `json:"coinsDelta"`
	XPDelta     int64     `json:"xpDelta"`
	RatingDelta int       `json:"ratingDelta"`
	FoughtAt    time.Time `json:"foughtAt"`
}

type opponentIntelDTO struct {
	CombatRatingBand string   `json:"combatRatingBand"`
	CommonTactics    []string `json:"commonTactics"`
	RecentForm       []string `json:"recentForm"`
}

type battleTodayResponse struct {
	Phase            string            `json:"phase"`
	CountdownSeconds int64             `json:"countdownSeconds"`
	Eligible         bool              `json:"eligible"`
	LoadoutLocked    bool              `json:"loadoutLocked"`
	StakeCoins       int64             `json:"stakeCoins"`
	OpponentIntel    *opponentIntelDTO `json:"opponentIntel"`
	LatestFight      *fightSummaryDTO  `json:"latestFight"`
}

// battlePhase computes the current night-cycle phase and the seconds to
// the next phase boundary, in game time.
func (s *Server) battlePhase(ctx context.Context, now time.Time) (phase string, night string, countdown int64) {
	loc := s.gameTimezone()
	local := now.In(loc)
	midnight := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, loc)
	lockH, lockM, err := parseHHMM(s.cfg.LoadoutLockTime)
	if err != nil {
		lockH, lockM = 23, 55
	}
	lockAt := midnight.Add(time.Duration(lockH)*time.Hour + time.Duration(lockM)*time.Minute)
	pairH, pairM, err := parseHHMM(s.pairingTime())
	if err != nil {
		pairH, pairM = lockH, lockM
	}
	pairAt := midnight.Add(time.Duration(pairH)*time.Hour + time.Duration(pairM)*time.Minute)

	if pairAt.Before(lockAt) && !local.Before(pairAt) && local.Before(lockAt) {
		// Planning night: tomorrow's opponents are known, builds editable.
		night = midnight.AddDate(0, 0, 1).Format("2006-01-02")
		countdown = int64(lockAt.Sub(local).Seconds())
		return PhasePlanning, night, countdown
	}
	if local.Before(lockAt) {
		// 00:00–pairing: today's fight already happened (or there was none).
		night = midnight.Format("2006-01-02")
		next := lockAt
		if pairAt.Before(lockAt) {
			next = pairAt
		}
		countdown = int64(next.Sub(local).Seconds())
		run, err := s.store.GetNightRun(ctx, night)
		switch {
		case err == nil && run.CompletedAt != nil:
			phase = PhaseSettled
		case err == nil && run.StartedAt != nil:
			phase = PhaseFighting
		default:
			phase = PhasePrep
		}
		return phase, night, countdown
	}

	// lock–24:00: locked for tomorrow's fight.
	night = midnight.AddDate(0, 0, 1).Format("2006-01-02")
	countdown = int64(midnight.AddDate(0, 0, 1).Sub(local).Seconds())
	phase = PhaseLocked
	return phase, night, countdown
}

// handleBattleToday implements GET /api/v1/battle/today.
func (s *Server) handleBattleToday(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()

	now := time.Now()
	phase, night, countdown := s.battlePhase(ctx, now)

	locked, err := s.isLoadoutLocked(r, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	eligible := false
	admission, err := s.store.GetAdmission(ctx, user.ID)
	if err == nil && admission.Status == store.AdmissionActive {
		if bal, err := s.ledger.Balances(ctx, user.ID); err == nil {
			eligible = bal.CashCoins >= s.cfg.FightStakeCoins
		}
	}

	resp := battleTodayResponse{
		Phase:            phase,
		CountdownSeconds: countdown,
		Eligible:         eligible,
		LoadoutLocked:    locked,
		StakeCoins:       s.cfg.FightStakeCoins,
	}

	// Opponent intel once a pool exists for the relevant night.
	if run, err := s.store.GetNightRun(ctx, night); err == nil && run.LockedAt != nil {
		intel, err := s.store.GetPoolIntel(ctx, night)
		if err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
		if intel.CombatRatingBand != "" {
			form, err := s.store.RecentResults(ctx, user.ID, 5)
			if err != nil {
				writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
				return
			}
			resp.OpponentIntel = &opponentIntelDTO{
				CombatRatingBand: intel.CombatRatingBand,
				CommonTactics:    intel.CommonTactics,
				RecentForm:       form,
			}
		}
	}

	if latest, err := s.store.LatestFightSummary(ctx, user.ID); err == nil {
		resp.LatestFight = &fightSummaryDTO{
			ID:          latest.ID,
			Result:      latest.Result,
			CoinsDelta:  latest.CoinsDelta,
			XPDelta:     latest.XPDelta,
			RatingDelta: latest.RatingDelta,
			FoughtAt:    latest.FoughtAt,
		}
	} else if !errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	writeJSON(w, http.StatusOK, resp)
}

type fightEventDTO struct {
	Seq   int            `json:"seq"`
	Type  string         `json:"type"`
	Actor string         `json:"actor"`
	Data  map[string]any `json:"data"`
}

type fightDetailResponse struct {
	Summary        fightSummaryDTO `json:"summary"`
	Events         []fightEventDTO `json:"events"`
	Explanation    []string        `json:"explanation"`
	Recommendation *string         `json:"recommendation"`
	ConfigVersion  string          `json:"configVersion"`
	Night          string          `json:"night"`
	Opponent       *fightFoeDTO    `json:"opponent"`
}

// fightFoeDTO is the other fighter's public card on a result page; null
// when the other side was not a player.
type fightFoeDTO struct {
	Username string `json:"username"`
	Level    int    `json:"level"`
	District string `json:"district"`
}

// handleFightDetail implements GET /api/v1/battle/fights/{fightId}.
func (s *Server) handleFightDetail(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()

	fightID := chi.URLParam(r, "fightId")
	if !isUUID(fightID) {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "fightId must be a UUID")
		return
	}

	fight, fp, err := s.store.GetFightForParticipant(ctx, fightID, user.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		// Distinguish "no such fight" (404) from "not your fight" (403).
		var exists bool
		if qerr := s.store.Pool().QueryRow(ctx,
			`SELECT EXISTS (SELECT 1 FROM fights WHERE id = $1)`, fightID,
		).Scan(&exists); qerr != nil || !exists {
			writeError(w, http.StatusNotFound, CodeNotFound, "fight not found")
			return
		}
		writeError(w, http.StatusForbidden, CodeForbidden, "not a participant of this fight")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if fight.SettledAt == nil || fp.Result == nil {
		writeError(w, http.StatusConflict, CodeConflict, "fight is not settled yet")
		return
	}

	eventRows, err := s.store.ListFightEvents(ctx, fightID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	events := make([]fightEventDTO, 0, len(eventRows))
	for _, e := range eventRows {
		actor := e.Actor
		data := make(map[string]any, len(e.Data))
		for key, value := range e.Data {
			data[key] = value
		}
		if fp.Side == "OPPONENT" {
			switch actor {
			case "PLAYER":
				actor = "OPPONENT"
			case "OPPONENT":
				actor = "PLAYER"
			}
			swapEventValues(data, "playerHp", "opponentHp")
			swapEventValues(data, "playerMaxHp", "opponentMaxHp")
			if e.Type == "END" {
				data["label"] = *fp.Result
			}
		}
		events = append(events, fightEventDTO{Seq: e.Seq, Type: e.Type, Actor: actor, Data: data})
	}

	explanation := fp.Explanation
	recommendation := fp.Recommendation
	// Compatibility for fights settled before participant narratives existed.
	// The old fight-level copy is only correct for the PLAYER side.
	if len(explanation) == 0 && fp.Side == "PLAYER" {
		explanation = fight.Explanation
		recommendation = fight.Recommendation
	}
	if explanation == nil {
		explanation = []string{}
	}
	var foe *fightFoeDTO
	if otherID, oerr := s.store.OtherFighter(ctx, fightID, user.ID); oerr == nil && otherID != "" {
		if p, perr := s.store.GetPublicProfile(ctx, otherID); perr == nil {
			foe = &fightFoeDTO{Username: p.Username, Level: p.Level, District: p.DistrictName}
		}
	}
	writeJSON(w, http.StatusOK, fightDetailResponse{
		Summary: fightSummaryDTO{
			ID:          fight.ID,
			Result:      *fp.Result,
			CoinsDelta:  fp.CoinsDelta,
			XPDelta:     fp.XPDelta,
			RatingDelta: fp.RatingDelta,
			FoughtAt:    *fight.SettledAt,
		},
		Events:         events,
		Explanation:    explanation,
		Recommendation: recommendation,
		ConfigVersion:  fight.ConfigVersion,
		Night:          fight.Night,
		Opponent:       foe,
	})
}

func swapEventValues(data map[string]any, first, second string) {
	firstValue, hasFirst := data[first]
	secondValue, hasSecond := data[second]
	if hasSecond {
		data[first] = secondValue
	} else {
		delete(data, first)
	}
	if hasFirst {
		data[second] = firstValue
	} else {
		delete(data, second)
	}
}
