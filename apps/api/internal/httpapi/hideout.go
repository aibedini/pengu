package httpapi

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"pengu/internal/hideout"
)

// Error codes for the hideout endpoints.
const (
	CodeQueueBusy         = "BUILD_QUEUE_BUSY"
	CodeInsufficientStock = "INSUFFICIENT_RESOURCES"
	CodeRequirementNotMet = "REQUIREMENT_NOT_MET"
)

type hideoutBuildingDTO struct {
	Slot     int    `json:"slot"`
	Building string `json:"building"`
	Level    int    `json:"level"`
}

type hideoutQueueDTO struct {
	Slot        int              `json:"slot"`
	Building    string           `json:"building"`
	TargetLevel int              `json:"targetLevel"`
	Cost        map[string]int64 `json:"cost"`
	StartedAt   time.Time        `json:"startedAt"`
	FinishesAt  time.Time        `json:"finishesAt"`
}

type hideoutGoodDTO struct {
	Key     string `json:"key"`
	Amount  int64  `json:"amount"`
	PerHour int64  `json:"perHour"`
}

type hideoutDTO struct {
	ID          string               `json:"id"`
	Name        string               `json:"name"`
	IsHome      bool                 `json:"isHome"`
	District    hideoutDistrictDTO   `json:"district"`
	ServerTime  time.Time            `json:"serverTime"`
	Capacity    int64                `json:"capacity"`
	Goods       []hideoutGoodDTO     `json:"goods"`
	Buildings   []hideoutBuildingDTO `json:"buildings"`
	Queue       *hideoutQueueDTO     `json:"queue"`
	Options     []hideoutOptionDTO   `json:"options"`
	Knowhow     knowhowDTO           `json:"knowhow"`
	Techs       []techDTO            `json:"techs"`
	Crew        crewDTO              `json:"crew"`
	ShieldUntil *time.Time           `json:"shieldUntil"`
}

type crewDTO struct {
	Total    int            `json:"total"`
	Idle     int            `json:"idle"`
	Cap      int            `json:"cap"`
	Morale   int            `json:"morale"`
	HireFish int64          `json:"hireFish"`
	Jobs     map[string]int `json:"jobs"`
	// BaseYield is what one worker makes per hour at 100% morale, by job
	// (fishers: fish, runners: the district good, accountants: know-how).
	// Real output is scaled by morale.
	BaseYield map[string]int `json:"baseYield"`
	// UnitCaps: how many a building lets you give each fighting job
	// (absent = no limit). Units: attack, defence and carry per penguin.
	UnitCaps     map[string]int `json:"unitCaps"`
	Units        []hideout.Unit `json:"units"`
	AttackPower  int            `json:"attackPower"`
	DefensePower int            `json:"defensePower"`
	Carry        int64          `json:"carry"`
}

type knowhowDTO struct {
	Amount  int64 `json:"amount"`
	PerHour int64 `json:"perHour"`
}

type techDTO struct {
	Key         string   `json:"key"`
	Name        string   `json:"name"`
	Branch      string   `json:"branch"`
	Cost        int64    `json:"cost"`
	Description string   `json:"description"`
	Effect      string   `json:"effect"`
	Requires    []string `json:"requires"`
	Missing     []string `json:"missing"`
	Researched  bool     `json:"researched"`
}

type requirementDTO struct {
	Building string `json:"building"`
	Level    int    `json:"level"`
}

type nextLevelDTO struct {
	Level        int              `json:"level"`
	Cost         map[string]int64 `json:"cost"`
	BuildSeconds int64            `json:"buildSeconds"`
}

type hideoutOptionDTO struct {
	Building    string           `json:"building"`
	Name        string           `json:"name"`
	Description string           `json:"description"`
	Effect      string           `json:"effect"`
	Level       int              `json:"level"`
	Slot        *int             `json:"slot"`
	Next        *nextLevelDTO    `json:"next"`
	Requires    []requirementDTO `json:"requires"`
	Missing     []requirementDTO `json:"missing"`
	NeedsHQ     bool             `json:"needsHeadquarters"`
	Tech        *string          `json:"tech"`
	NeedsTech   bool             `json:"needsTech"`
	// Gain: what the next level adds (per-hour production by resource,
	// "storage", "crewCap", "morale"). Empty at max level.
	Gain map[string]int64 `json:"gain"`
}

func toRequirementDTOs(rs []hideout.Requirement) []requirementDTO {
	out := make([]requirementDTO, 0, len(rs))
	for _, r := range rs {
		out = append(out, requirementDTO{Building: r.Building, Level: r.Level})
	}
	return out
}

type hideoutDistrictDTO struct {
	ID     int    `json:"id"`
	Name   string `json:"name"`
	Racket string `json:"racket"`
}

func toHideoutDTO(v hideout.View) hideoutDTO {
	out := hideoutDTO{
		ID: v.ID, Name: v.Name, IsHome: v.IsHome,
		District:   hideoutDistrictDTO{ID: v.DistrictID, Name: v.DistrictName, Racket: v.Racket},
		ServerTime: v.At.UTC(),
		Capacity:   v.Cap,
		Goods:      make([]hideoutGoodDTO, 0, len(hideout.AllResources)),
		Buildings:  make([]hideoutBuildingDTO, 0, len(v.Buildings)),
	}
	for _, r := range hideout.AllResources {
		out.Goods = append(out.Goods, hideoutGoodDTO{Key: r, Amount: v.Stock[r] / hideout.Milli, PerHour: v.PerHour[r]})
	}
	for _, b := range v.Buildings {
		out.Buildings = append(out.Buildings, hideoutBuildingDTO{Slot: b.Slot, Building: b.Key, Level: b.Level})
	}
	out.Options = make([]hideoutOptionDTO, 0, len(v.Options))
	for _, o := range v.Options {
		d := hideoutOptionDTO{
			Building: o.Spec.Key, Name: o.Spec.Name, Description: o.Spec.Description, Effect: o.Spec.Effect,
			Level: o.Level, Requires: toRequirementDTOs(o.Spec.Requires), Missing: toRequirementDTOs(o.Missing),
			NeedsHQ: o.NeedsHQ, NeedsTech: o.NeedsTech, Gain: o.Gain,
		}
		if d.Gain == nil {
			d.Gain = map[string]int64{}
		}
		if o.Spec.Tech != "" {
			tech := o.Spec.Tech
			d.Tech = &tech
		}
		if o.Slot >= 0 {
			slot := o.Slot
			d.Slot = &slot
		}
		if n := o.Next; n != nil {
			d.Next = &nextLevelDTO{Level: n.Level, Cost: n.Cost, BuildSeconds: n.Seconds}
		}
		out.Options = append(out.Options, d)
	}
	out.Knowhow = knowhowDTO{Amount: v.Stock[hideout.Knowhow] / hideout.Milli, PerHour: v.PerHour[hideout.Knowhow]}
	out.Techs = make([]techDTO, 0, len(v.Techs))
	for _, t := range v.Techs {
		out.Techs = append(out.Techs, techDTO{
			Key: t.Tech.Key, Name: t.Tech.Name, Branch: t.Tech.Branch, Cost: t.Tech.Cost,
			Description: t.Tech.Description, Effect: t.Tech.Effect,
			Requires: nonNil(t.Tech.Requires), Missing: nonNil(t.Missing), Researched: t.Researched,
		})
	}
	out.Crew = crewDTO{Total: v.Crew.Total, Idle: v.Crew.Idle(), Cap: v.CrewCap, Morale: v.Morale,
		HireFish: hideout.CrewHireFish, Jobs: map[string]int{},
		BaseYield: map[string]int{
			hideout.JobFishers:     hideout.FishPerFisher,
			hideout.JobRunners:     hideout.GoodPerRunner,
			hideout.JobAccountants: hideout.KnowhowPerAccount,
		}}
	for _, j := range hideout.Jobs {
		out.Crew.Jobs[j] = v.Crew.Job(j)
	}
	out.Crew.UnitCaps, out.Crew.Units = map[string]int{}, hideout.Units
	for _, u := range hideout.Units {
		if c := hideout.UnitCap(u.Job, v.Levels); c >= 0 {
			out.Crew.UnitCaps[u.Job] = c
		}
	}
	out.Crew.AttackPower = hideout.AttackPower(v.Crew, v.Levels)
	out.Crew.DefensePower = hideout.DefensePower(v.Crew, v.Levels)
	out.Crew.Carry = hideout.Carry(v.Crew, v.Levels)
	if v.ShieldUntil != nil && v.ShieldUntil.After(v.At) {
		t := v.ShieldUntil.UTC()
		out.ShieldUntil = &t
	}
	if q := v.Queue; q != nil {
		out.Queue = &hideoutQueueDTO{
			Slot: q.Slot, Building: q.Building, TargetLevel: q.TargetLevel, Cost: q.Cost,
			StartedAt: q.StartedAt.UTC(), FinishesAt: q.FinishesAt.UTC(),
		}
	}
	return out
}

// handleGetHideout implements GET /api/v1/hideout.
func (s *Server) handleGetHideout(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	v, err := s.hideout.Get(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, toHideoutDTO(v))
}

type upgradeRequest struct {
	Building string `json:"building"`
}

// handleUpgradeBuilding implements POST /api/v1/hideout/buildings/{slot}/upgrade.
func (s *Server) handleUpgradeBuilding(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.hideoutActionLimiter.Allow(user.ID) {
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
	v, err := s.hideout.Upgrade(r.Context(), user.ID, slot, req.Building)
	switch {
	case err == nil:
		s.onGameEvent(r.Context(), user.ID, eventBuildStarted)
		writeJSON(w, http.StatusOK, toHideoutDTO(v))
	case errors.Is(err, hideout.ErrInvalidSlot), errors.Is(err, hideout.ErrUnknownBuilding),
		errors.Is(err, hideout.ErrSlotMismatch), errors.Is(err, hideout.ErrAlreadyBuilt):
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, err.Error())
	case errors.Is(err, hideout.ErrQueueBusy):
		writeError(w, http.StatusConflict, CodeQueueBusy, "a construction is already in progress")
	case errors.Is(err, hideout.ErrMaxLevel), errors.Is(err, hideout.ErrHeadquartersTooLow), errors.Is(err, hideout.ErrLocked):
		writeError(w, http.StatusConflict, CodeRequirementNotMet, err.Error())
	case errors.Is(err, hideout.ErrInsufficientStock):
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
	Name        string            `json:"name"`
	Description string            `json:"description"`
	Effect      string            `json:"effect"`
	Requires    []requirementDTO  `json:"requires"`
	Tech        *string           `json:"tech"`
	Levels      []catalogLevelDTO `json:"levels"`
}

// hideoutCatalogLevels is how many levels the catalog endpoint lists: all of them.
const hideoutCatalogLevels = hideout.MaxLevel

// handleHideoutCatalog implements GET /api/v1/hideout/catalog. Costs that need
// the district racket good are reported under the key "racket".
func (s *Server) handleHideoutCatalog(w http.ResponseWriter, _ *http.Request) {
	out := struct {
		Version   string               `json:"version"`
		Buildings []catalogBuildingDTO `json:"buildings"`
	}{Version: hideout.CatalogVersion}
	for _, spec := range hideout.Catalog {
		b := catalogBuildingDTO{Key: spec.Key, Name: spec.Name, Description: spec.Description,
			Effect: spec.Effect, Requires: toRequirementDTOs(spec.Requires)}
		if spec.Tech != "" {
			tech := spec.Tech
			b.Tech = &tech
		}
		for lvl := 1; lvl <= hideoutCatalogLevels; lvl++ {
			b.Levels = append(b.Levels, catalogLevelDTO{
				Level:        lvl,
				Cost:         hideout.UpgradeCost(spec, lvl, "racket"),
				BuildSeconds: int64(hideout.UpgradeTime(spec, lvl).Seconds()),
			})
		}
		out.Buildings = append(out.Buildings, b)
	}
	w.Header().Set("Cache-Control", "public, max-age=300")
	writeJSON(w, http.StatusOK, out)
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

// handleResearch implements POST /api/v1/hideout/research/{tech}.
func (s *Server) handleResearch(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.hideoutActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return
	}
	v, err := s.hideout.Research(r.Context(), user.ID, chi.URLParam(r, "tech"))
	switch {
	case err == nil:
		s.onGameEvent(r.Context(), user.ID, eventResearched)
		writeJSON(w, http.StatusOK, toHideoutDTO(v))
	case errors.Is(err, hideout.ErrUnknownTech):
		writeError(w, http.StatusNotFound, CodeNotFound, "unknown research")
	case errors.Is(err, hideout.ErrAlreadyResearched), errors.Is(err, hideout.ErrTechLocked):
		writeError(w, http.StatusConflict, CodeRequirementNotMet, err.Error())
	case errors.Is(err, hideout.ErrNotEnoughKnowhow):
		writeError(w, http.StatusConflict, CodeInsufficientStock, "not enough know-how")
	default:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
	}
}
