package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"pengu/internal/fight"
	"pengu/internal/store"
)

// opponentCard is what a fighter may see about tonight's opponent.
type opponentCard struct {
	Username    string          `json:"username"`
	Level       int             `json:"level"`
	Rating      int             `json:"rating"`
	District    string          `json:"district"`
	Power       int             `json:"power"`
	Guard       int             `json:"guard"`
	Speed       int             `json:"speed"`
	Tactics     int             `json:"tactics"`
	MaxHP       int             `json:"maxHp"`
	Perks       []fight.Perk    `json:"perks"`
	Finisher    fight.Trigger   `json:"finisher"`
	RecentPlans [][3]fight.Card `json:"recentPlans"`
}

type opponentResponse struct {
	// Status is WAITING (no opponent yet) or READY.
	Status   string           `json:"status"`
	PairsAt  *time.Time       `json:"pairsAt,omitempty"`
	LocksAt  *time.Time       `json:"locksAt,omitempty"`
	Night    string           `json:"night,omitempty"`
	Opponent *opponentCard    `json:"opponent,omitempty"`
	Team     []store.TeamPair `json:"team"`
}

// nextAt returns the next game-time occurrence of HH:MM after now.
func (s *Server) nextAt(now time.Time, hhmm string) *time.Time {
	h, m, err := parseHHMM(hhmm)
	if err != nil {
		return nil
	}
	loc := s.gameTimezone()
	local := now.In(loc)
	t := time.Date(local.Year(), local.Month(), local.Day(), h, m, 0, 0, loc)
	if !t.After(local) {
		t = t.AddDate(0, 0, 1)
	}
	return &t
}

func (s *Server) pairingTime() string {
	if s.cfg.PairingTime != "" {
		return s.cfg.PairingTime
	}
	return s.cfg.LoadoutLockTime
}

// handleOpponent implements GET /battle/opponent: from the planning hour
// until the fight, the fighter sees their fixed opponent's stat split,
// perks, finisher trigger and the plans of their last 5 fights (never the
// plan they will play tonight), plus their district's matchups.
func (s *Server) handleOpponent(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	now := time.Now()
	resp := opponentResponse{Status: "WAITING", Team: []store.TeamPair{}}

	night, err := s.store.UpcomingPairedNight(ctx, user.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		resp.PairsAt = s.nextAt(now, s.pairingTime())
		writeJSON(w, http.StatusOK, resp)
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	oppID, err := s.store.OpponentOf(ctx, night, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	prof, err := s.store.GetPublicProfile(ctx, oppID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	b, frozen, err := s.store.NightBuild(ctx, night, oppID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if !frozen {
		b, _, err = s.store.GetFightBuild(ctx, oppID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
		b = b.Normalize(fight.PerkSlots(prof.Level))
	}
	plans, err := s.store.RecentPlans(ctx, oppID, 5)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	resp.Status = "READY"
	resp.Night = night
	resp.LocksAt = s.nextAt(now, s.cfg.LoadoutLockTime)
	resp.Opponent = &opponentCard{
		Username: prof.Username, Level: prof.Level, Rating: prof.MMR, District: prof.DistrictName,
		Power: b.Power, Guard: b.Guard, Speed: b.Speed, Tactics: b.Tactics, MaxHP: fight.MaxHP(b),
		Perks: b.Perks, Finisher: b.Finisher, RecentPlans: plans,
	}
	if district, err := s.store.TurfDistrictTonight(ctx, night, user.ID); err == nil && district > 0 {
		if team, err := s.store.DistrictPairs(ctx, night, district); err == nil {
			resp.Team = team
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

// handleFightAnalysis implements GET /battle/fights/{id}/analysis: the
// fight is re-run 200 times per plan with every single-card change, and
// the biggest improvement is named. Computed once, then cached.
func (s *Server) handleFightAnalysis(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	id := chi.URLParam(r, "fightId")
	if !isUUID(id) {
		writeError(w, http.StatusNotFound, CodeNotFound, "fight not found")
		return
	}
	if raw, ok, err := s.store.GetFightAnalysis(ctx, id, user.ID); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	} else if ok {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(raw)
		return
	}
	v, err := s.store.GetFightVerification(ctx, id, user.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, CodeNotFound, "fight not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	mine, theirs := "player", "opponent"
	if v.PlayerB == user.ID {
		mine, theirs = theirs, mine
	}
	me, ok1 := buildFromInputs(v.Inputs[mine])
	opp, ok2 := buildFromInputs(v.Inputs[theirs])
	if !ok1 || !ok2 || v.ConfigVersion != fight.ConfigVersion {
		writeError(w, http.StatusConflict, CodeInvalidRequest, "this fight can't be analysed (older engine)")
		return
	}
	a := fight.Analyze(v.Seed, me, opp)
	if err := s.store.SaveFightAnalysis(ctx, id, user.ID, a); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, a)
}

func buildFromInputs(v any) (fight.Build, bool) {
	raw, err := json.Marshal(v)
	if err != nil || v == nil {
		return fight.Build{}, false
	}
	var b fight.Build
	if err := json.Unmarshal(raw, &b); err != nil {
		return fight.Build{}, false
	}
	return b, true
}
