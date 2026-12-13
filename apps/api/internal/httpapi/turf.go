package httpapi

import (
	"context"
	"errors"
	"net/http"
	"time"

	"pengu/internal/hideout"
	"pengu/internal/store"
)

// Error codes for district moves.
const (
	CodeMoveCooldown = "MOVE_COOLDOWN"
)

// turfCacheTTL bounds how stale the shared city standings may be. They
// change only at lock and after the night run, so a short TTL keeps the
// counting queries off the hot path at 50k players.
const turfCacheTTL = 15 * time.Second

type cityTurf struct {
	Districts []store.DistrictStanding `json:"districts"`
	LastWar   []store.TurfResult       `json:"lastWar"`
}

type turfMeDTO struct {
	DistrictID      int           `json:"districtId"`
	MoveAvailableAt *time.Time    `json:"moveAvailableAt"`
	Latest          *store.MyTurf `json:"latest"`
}

type turfDTO struct {
	NextNight      string                   `json:"nextNight"`
	StakeCoins     int64                    `json:"stakeCoins"`
	FightStake     int64                    `json:"fightStakeCoins"`
	HouseCutPct    int64                    `json:"houseCutPct"`
	CoinValueToman int64                    `json:"coinValueToman"`
	Districts      []store.DistrictStanding `json:"districts"`
	LastWar        []store.TurfResult       `json:"lastWar"`
	Me             turfMeDTO                `json:"me"`
}

// nextFightNight is the date of the next 00:00 fight in game time.
func (s *Server) nextFightNight(now time.Time) string {
	local := now.In(s.gameTimezone())
	midnight := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, local.Location())
	return midnight.AddDate(0, 0, 1).Format("2006-01-02")
}

func (s *Server) loadCityTurf(ctx context.Context, night string) (cityTurf, error) {
	return s.turfCache.Get(ctx, night, func(ctx context.Context) (cityTurf, error) {
		districts, err := s.store.DistrictStandings(ctx, night)
		if err != nil {
			return cityTurf{}, err
		}
		last, err := s.store.LatestTurfResults(ctx)
		if err != nil {
			return cityTurf{}, err
		}
		return cityTurf{Districts: districts, LastWar: last}, nil
	})
}

// handleTurf implements GET /api/v1/turf: the city map, last night's turf
// war and the player's own team.
func (s *Server) handleTurf(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	night := s.nextFightNight(time.Now())
	city, err := s.loadCityTurf(ctx, night)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	v, err := s.hideout.Get(ctx, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	me := turfMeDTO{DistrictID: v.DistrictID}
	var changedAt *time.Time
	if err := s.store.Pool().QueryRow(ctx, `SELECT district_changed_at, district_id FROM hideouts WHERE user_id = $1 AND is_home`, user.ID).Scan(&changedAt, &me.DistrictID); err == nil && changedAt != nil {
		at := changedAt.Add(s.cfg.DistrictMoveCooldown).UTC()
		if at.After(time.Now()) {
			me.MoveAvailableAt = &at
		}
	}
	if me.Latest, err = s.store.LatestTurfFor(ctx, user.ID); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, turfDTO{
		NextNight: night, StakeCoins: s.cfg.TurfStakeCoins, FightStake: s.cfg.FightStakeCoins,
		HouseCutPct: s.cfg.TurfHouseCutPct, CoinValueToman: s.cfg.CoinValueToman,
		Districts: city.Districts, LastWar: city.LastWar, Me: me,
	})
}

type moveDistrictRequest struct {
	DistrictID int `json:"districtId"`
}

// handleMoveDistrict implements POST /api/v1/hideout/district.
func (s *Server) handleMoveDistrict(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.hideoutActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return
	}
	var req moveDistrictRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if in, err := s.family.InFamily(r.Context(), user.ID); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	} else if in {
		writeError(w, http.StatusConflict, CodeLeaveFamilyFirst, "leave your family before moving to another district")
		return
	}
	if full, err := s.districtFull(r, req.DistrictID); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	} else if full {
		writeError(w, http.StatusConflict, CodeDistrictFull, "this district already holds 40% of the city's fighters; pick another")
		return
	}
	v, err := s.hideout.MoveDistrict(r.Context(), user.ID, req.DistrictID, s.cfg.DistrictMoveCooldown)
	var cd hideout.MoveCooldownError
	switch {
	case err == nil:
		s.onGameEvent(r.Context(), user.ID, eventDistrictMoved)
		writeJSON(w, http.StatusOK, toHideoutDTO(v))
	case errors.As(err, &cd):
		writeError(w, http.StatusConflict, CodeMoveCooldown, "you can move again at "+cd.Until.UTC().Format(time.RFC3339))
	case errors.Is(err, hideout.ErrUnknownDistrict), errors.Is(err, hideout.ErrSameDistrict):
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, err.Error())
	default:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
	}
}
