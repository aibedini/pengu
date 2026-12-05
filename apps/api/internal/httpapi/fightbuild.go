package httpapi

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"pengu/internal/fight"
)

// CodeCardLocked: the build uses a card or finisher still locked for a
// new fighter.
const CodeCardLocked = "CARD_LOCKED"

// fightBuildResponse is GET/PUT /battle/build.
type fightBuildResponse struct {
	Build     fight.Build     `json:"build"`
	Saved     bool            `json:"saved"`
	Locked    bool            `json:"locked"`
	Level     int             `json:"level"`
	PerkSlots int             `json:"perkSlots"`
	MaxHP     int             `json:"maxHp"`
	Rules     fightBuildRules `json:"rules"`
	// Unlocks is the new-fighter ladder (FEINT, then every finisher).
	Unlocks []fight.UnlockStep `json:"unlocks"`
}

// fightUnlocks returns what the player has unlocked.
func (s *Server) fightUnlocks(ctx context.Context, userID string, level int) (fight.Unlocks, []fight.UnlockStep, error) {
	nights, street, err := s.store.FightCounts(ctx, userID)
	if err != nil {
		return fight.Unlocks{}, nil, err
	}
	u, steps := fight.UnlocksFor(level, nights, street)
	return u, steps, nil
}

type fightBuildRules struct {
	Budget   int             `json:"budget"`
	StatMin  int             `json:"statMin"`
	StatMax  int             `json:"statMax"`
	Cards    []fight.Card    `json:"cards"`
	Triggers []fight.Trigger `json:"triggers"`
	Perks    []fight.Perk    `json:"perks"`
	Version  string          `json:"version"`
}

func (s *Server) fightBuildState(r *http.Request, userID string) (fightBuildResponse, error) {
	ctx := r.Context()
	level := 1
	if ps, err := s.store.GetPlayerStats(ctx, userID); err == nil {
		level = ps.Level
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return fightBuildResponse{}, err
	}
	b, saved, err := s.store.GetFightBuild(ctx, userID)
	if err != nil {
		return fightBuildResponse{}, err
	}
	locked, err := s.isBuildLocked(r, userID)
	if err != nil {
		return fightBuildResponse{}, err
	}
	slots := fight.PerkSlots(level)
	u, steps, err := s.fightUnlocks(ctx, userID, level)
	if err != nil {
		return fightBuildResponse{}, err
	}
	b = u.Fit(b.Normalize(slots))
	return fightBuildResponse{
		Build: b, Saved: saved, Locked: locked, Level: level, PerkSlots: slots, MaxHP: fight.MaxHP(b), Unlocks: steps,
		Rules: fightBuildRules{
			Budget: fight.StatBudget, StatMin: fight.StatMin, StatMax: fight.StatMax,
			Cards: fight.Cards, Triggers: fight.Triggers, Perks: fight.Perks, Version: fight.ConfigVersion,
		},
	}, nil
}

// isBuildLocked: builds stay editable through the planning night and
// lock at LOADOUT_LOCK_TIME until the fight; a build frozen for a night
// that has not run yet stays locked too (late or catch-up runs).
func (s *Server) isBuildLocked(r *http.Request, userID string) (bool, error) {
	locked, err := loadoutLockedAt(time.Now(), s.gameTimezone(), s.cfg.LoadoutLockTime, s.cfg.FightTime, false)
	if err != nil || locked {
		return locked, err
	}
	return s.store.HasPendingFrozenBuild(r.Context(), userID)
}

// handleGetFightBuild returns the player's fight build and the rules.
func (s *Server) handleGetFightBuild(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	resp, err := s.fightBuildState(r, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

// handlePutFightBuild saves a build. The server validates everything
// (budget, ranges, cards, trigger, perks and perk slots for the level);
// after tonight's lock the build is frozen (409).
func (s *Server) handlePutFightBuild(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if _, ok := requireIdempotencyKey(w, r); !ok {
		return
	}
	locked, err := s.isBuildLocked(r, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if locked {
		writeError(w, http.StatusConflict, CodeLoadoutLocked, "fight build is locked for tonight's fight")
		return
	}
	var b fight.Build
	if !decodeJSON(w, r, &b) {
		return
	}
	level := 1
	if ps, err := s.store.GetPlayerStats(r.Context(), user.ID); err == nil {
		level = ps.Level
	}
	if b.Perks == nil {
		b.Perks = []fight.Perk{}
	}
	if err := b.Validate(fight.PerkSlots(level)); err != nil {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, err.Error())
		return
	}
	u, _, err := s.fightUnlocks(r.Context(), user.ID, level)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if err := u.Check(b); err != nil {
		writeError(w, http.StatusBadRequest, CodeCardLocked, "that card or finisher is not unlocked yet")
		return
	}
	b.UserID = user.ID
	if err := s.store.SaveFightBuild(r.Context(), b); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	resp, err := s.fightBuildState(r, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

// fightVerifyResponse lets a participant re-run their fight.
type fightVerifyResponse struct {
	FightID       string         `json:"fightId"`
	Night         string         `json:"night"`
	ConfigVersion string         `json:"configVersion"`
	Seed          string         `json:"seed"`
	Inputs        map[string]any `json:"inputs"`
	SecretHash    *string        `json:"secretHash"`
	Secret        *string        `json:"secret"`
	// PlayerA/PlayerB are the PLAYER and OPPONENT user ids, part of the
	// seed formula, so anyone can re-derive the seed.
	PlayerA string `json:"playerA"`
	PlayerB string `json:"playerB"`
	// MySide is the caller's side; GET /battle/fights/{id} shows the
	// fight from it (actors swapped for OPPONENT).
	MySide string `json:"mySide"`
	// SeedMatches is set once the secret is public: the stored seed equals
	// hash(secret, fight, both players).
	SeedMatches *bool `json:"seedMatches"`
}

// handleFightVerify returns the commit-reveal data of one of the
// player's fights.
func (s *Server) handleFightVerify(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	id := chi.URLParam(r, "fightId")
	if !isUUID(id) {
		writeError(w, http.StatusNotFound, CodeNotFound, "fight not found")
		return
	}
	v, err := s.store.GetFightVerification(r.Context(), id, user.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, CodeNotFound, "fight not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	resp := fightVerifyResponse{
		FightID: v.FightID, Night: v.Night, ConfigVersion: v.ConfigVersion,
		Seed: formatSeed(v.Seed), Inputs: v.Inputs, SecretHash: v.SecretHash, Secret: v.Secret,
		PlayerA: v.PlayerA, PlayerB: v.PlayerB, MySide: "PLAYER",
	}
	if v.PlayerB == user.ID {
		resp.MySide = "OPPONENT"
	}
	if v.Secret != nil {
		ok := fight.Seed(*v.Secret, v.FightID, v.PlayerA, v.PlayerB) == v.Seed
		resp.SeedMatches = &ok
	}
	writeJSON(w, http.StatusOK, resp)
}

// formatSeed sends the 64-bit seed as a string (JavaScript numbers lose
// precision past 2^53).
func formatSeed(seed int64) string { return strconv.FormatInt(seed, 10) }
