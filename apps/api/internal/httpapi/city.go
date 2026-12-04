package httpapi

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"pengu/internal/city"
)

// Error codes for the city endpoints.
const (
	CodeQueueBusy         = "BUILD_QUEUE_BUSY"
	CodeInsufficientStock = "INSUFFICIENT_RESOURCES"
	CodeRequirementNotMet = "REQUIREMENT_NOT_MET"
)

type cityBuildingDTO struct {
	Slot     int    `json:"slot"`
	Building string `json:"building"`
	Level    int    `json:"level"`
}

type cityQueueDTO struct {
	Slot        int              `json:"slot"`
	Building    string           `json:"building"`
	TargetLevel int              `json:"targetLevel"`
	Cost        map[string]int64 `json:"cost"`
	StartedAt   time.Time        `json:"startedAt"`
	FinishesAt  time.Time        `json:"finishesAt"`
}

type cityResourceDTO struct {
	Key     string `json:"key"`
	Amount  int64  `json:"amount"`
	PerHour int64  `json:"perHour"`
}

type cityDTO struct {
	ID         string            `json:"id"`
	Name       string            `json:"name"`
	Island     cityIslandDTO     `json:"island"`
	ServerTime time.Time         `json:"serverTime"`
	Capacity   int64             `json:"capacity"`
	Resources  []cityResourceDTO `json:"resources"`
	Buildings  []cityBuildingDTO `json:"buildings"`
	Queue      *cityQueueDTO     `json:"queue"`
}

type cityIslandDTO struct {
	ID     int    `json:"id"`
	Name   string `json:"name"`
	Luxury string `json:"luxury"`
}

func toCityDTO(v city.View) cityDTO {
	out := cityDTO{
		ID: v.ID, Name: v.Name,
		Island:     cityIslandDTO{ID: v.IslandID, Name: v.IslandName, Luxury: v.Luxury},
		ServerTime: v.At.UTC(),
		Capacity:   v.Cap,
		Resources:  make([]cityResourceDTO, 0, len(city.AllResources)),
		Buildings:  make([]cityBuildingDTO, 0, len(v.Buildings)),
	}
	for _, r := range city.AllResources {
		out.Resources = append(out.Resources, cityResourceDTO{Key: r, Amount: v.Stock[r] / city.Milli, PerHour: v.PerHour[r]})
	}
	for _, b := range v.Buildings {
		out.Buildings = append(out.Buildings, cityBuildingDTO{Slot: b.Slot, Building: b.Key, Level: b.Level})
	}
	if q := v.Queue; q != nil {
		out.Queue = &cityQueueDTO{
			Slot: q.Slot, Building: q.Building, TargetLevel: q.TargetLevel, Cost: q.Cost,
			StartedAt: q.StartedAt.UTC(), FinishesAt: q.FinishesAt.UTC(),
		}
	}
	return out
}

// handleGetCity implements GET /api/v1/city.
func (s *Server) handleGetCity(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	v, err := s.city.Get(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, toCityDTO(v))
}

type upgradeRequest struct {
	Building string `json:"building"`
}

// handleUpgradeBuilding implements POST /api/v1/city/buildings/{slot}/upgrade.
func (s *Server) handleUpgradeBuilding(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.cityActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return
	}
	slot, err := strconv.Atoi(chi.URLParam(r, "slot"))
	if err != nil {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "slot must be an integer")
		return
	}
	var req upgradeRequest
	if r.ContentLength != 0 && !decodeJSON(w, r, &req) {
		return
	}
	v, err := s.city.Upgrade(r.Context(), user.ID, slot, req.Building)
	switch {
	case err == nil:
		writeJSON(w, http.StatusOK, toCityDTO(v))
	case errors.Is(err, city.ErrInvalidSlot), errors.Is(err, city.ErrUnknownBuilding),
		errors.Is(err, city.ErrSlotMismatch), errors.Is(err, city.ErrAlreadyBuilt):
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, err.Error())
	case errors.Is(err, city.ErrQueueBusy):
		writeError(w, http.StatusConflict, CodeQueueBusy, "a construction is already in progress")
	case errors.Is(err, city.ErrMaxLevel), errors.Is(err, city.ErrTownHallTooLow):
		writeError(w, http.StatusConflict, CodeRequirementNotMet, err.Error())
	case errors.Is(err, city.ErrInsufficientStock):
		writeError(w, http.StatusConflict, CodeInsufficientStock, "not enough resources")
	default:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
	}
}

type catalogLevelDTO struct {
	Level        int              `json:"level"`
	Cost         map[string]int64 `json:"cost"`
	BuildSeconds int64            `json:"buildSeconds"`
}

type catalogBuildingDTO struct {
	Key         string            `json:"key"`
	Description string            `json:"description"`
	Levels      []catalogLevelDTO `json:"levels"`
}

// cityCatalogLevels is how many levels the catalog endpoint lists.
const cityCatalogLevels = 10

// handleCityCatalog implements GET /api/v1/city/catalog. Costs that need the
// island luxury are reported under the key "luxury".
func (s *Server) handleCityCatalog(w http.ResponseWriter, _ *http.Request) {
	out := struct {
		Version   string               `json:"version"`
		Buildings []catalogBuildingDTO `json:"buildings"`
	}{Version: city.CatalogVersion}
	for _, spec := range city.Catalog {
		b := catalogBuildingDTO{Key: spec.Key, Description: spec.Description}
		for lvl := 1; lvl <= cityCatalogLevels; lvl++ {
			b.Levels = append(b.Levels, catalogLevelDTO{
				Level:        lvl,
				Cost:         city.UpgradeCost(spec, lvl, "luxury"),
				BuildSeconds: int64(city.UpgradeTime(spec, lvl).Seconds()),
			})
		}
		out.Buildings = append(out.Buildings, b)
	}
	w.Header().Set("Cache-Control", "public, max-age=300")
	writeJSON(w, http.StatusOK, out)
}
