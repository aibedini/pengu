package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"pengu/internal/store"
)

// DTOs matching PenguinResponse / Stats / PenguinLayer / InventoryItem in
// packages/contracts/openapi.yaml.

type statsDTO struct {
	Level        int   `json:"level"`
	Power        int   `json:"power"`
	Guard        int   `json:"guard"`
	Speed        int   `json:"speed"`
	Tactics      int   `json:"tactics"`
	CombatRating int   `json:"combatRating"`
	XP           int64 `json:"xp"`
}

type layerDTO struct {
	Slot     string  `json:"slot"`
	AssetURL *string `json:"assetUrl"`
	ItemName *string `json:"itemName"`
}

type itemStatsDTO struct {
	Power   int `json:"power"`
	Guard   int `json:"guard"`
	Speed   int `json:"speed"`
	Tactics int `json:"tactics"`
}

type inventoryItemDTO struct {
	ID       string       `json:"id"`
	ItemID   string       `json:"itemId"`
	Name     string       `json:"name"`
	Slot     string       `json:"slot"`
	Rarity   string       `json:"rarity"`
	AssetURL *string      `json:"assetUrl"`
	Stats    itemStatsDTO `json:"stats"`
	Effect   *string      `json:"effect"`
	Equipped bool         `json:"equipped"`
}

type penguinResponse struct {
	Stats         statsDTO           `json:"stats"`
	Layers        []layerDTO         `json:"layers"`
	LoadoutLocked bool               `json:"loadoutLocked"`
	Inventory     []inventoryItemDTO `json:"inventory"`
}

// effectiveStats aggregates base player stats with the bonuses of the
// equipped items and derives the combat rating.
func effectiveStats(ps store.PlayerStats, equipped []store.Item) statsDTO {
	dto := statsDTO{
		Level:   ps.Level,
		Power:   ps.Power,
		Guard:   ps.Guard,
		Speed:   ps.Speed,
		Tactics: ps.Tactics,
		XP:      ps.XP,
	}
	for _, it := range equipped {
		dto.Power += it.BasePower
		dto.Guard += it.BaseGuard
		dto.Speed += it.BaseSpeed
		dto.Tactics += it.BaseTactics
	}
	dto.CombatRating = store.CombatRating(dto.Power, dto.Guard, dto.Speed, dto.Tactics)
	return dto
}

// loadoutLockedAt reports whether loadout changes are locked at `now`.
// The daily window runs from lockTime (e.g. 23:55) until fightTime (e.g.
// 00:00, which may roll into the next day) in the game timezone, inclusive
// of lockTime and exclusive of fightTime. A loadout_locks row for the
// current game date (hasLockRow) locks for the whole day regardless.
func loadoutLockedAt(now time.Time, loc *time.Location, lockTime, fightTime string, hasLockRow bool) (bool, error) {
	if hasLockRow {
		return true, nil
	}
	lockH, lockM, err := parseHHMM(lockTime)
	if err != nil {
		return false, fmt.Errorf("invalid LOADOUT_LOCK_TIME %q", lockTime)
	}
	fightH, fightM, err := parseHHMM(fightTime)
	if err != nil {
		return false, fmt.Errorf("invalid FIGHT_TIME %q", fightTime)
	}

	local := now.In(loc)
	midnight := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, loc)
	lockStart := midnight.Add(time.Duration(lockH)*time.Hour + time.Duration(lockM)*time.Minute)
	fightAt := midnight.Add(time.Duration(fightH)*time.Hour + time.Duration(fightM)*time.Minute)
	if !fightAt.After(lockStart) {
		// Fight time is at/after midnight relative to the lock: the window
		// crosses into the next day (e.g. 23:55 -> 00:00).
		fightAt = fightAt.Add(24 * time.Hour)
	}
	return !local.Before(lockStart) && local.Before(fightAt), nil
}

func parseHHMM(s string) (int, int, error) {
	h, m, ok := strings.Cut(s, ":")
	if !ok {
		return 0, 0, fmt.Errorf("not HH:MM")
	}
	var hh, mm int
	if _, err := fmt.Sscanf(h, "%d", &hh); err != nil {
		return 0, 0, err
	}
	if _, err := fmt.Sscanf(m, "%d", &mm); err != nil {
		return 0, 0, err
	}
	if hh < 0 || hh > 23 || mm < 0 || mm > 59 || len(h) != 2 || len(m) != 2 {
		return 0, 0, fmt.Errorf("out of range")
	}
	return hh, mm, nil
}

// gameTimezone loads the configured game timezone (validated at startup).
func (s *Server) gameTimezone() *time.Location {
	loc, err := time.LoadLocation(s.cfg.GameTimezone)
	if err != nil {
		return time.UTC
	}
	return loc
}

// isLoadoutLocked combines the daily time window with the loadout_locks
// table for the current game date.
func (s *Server) isLoadoutLocked(r *http.Request, userID string) (bool, error) {
	loc := s.gameTimezone()
	now := time.Now()
	day := now.In(loc)
	hasRow, err := s.store.LoadoutLockExists(r.Context(), userID, day)
	if err != nil {
		return false, err
	}
	return loadoutLockedAt(now, loc, s.cfg.LoadoutLockTime, s.cfg.FightTime, hasRow)
}

// defaultPlayerStats is returned for users who predate penguin
// provisioning (created before Phase 5) so /penguin stays well-formed.
func defaultPlayerStats(userID string) store.PlayerStats {
	return store.PlayerStats{
		UserID: userID, Level: store.BaseLevel,
		Power: store.BaseStat, Guard: store.BaseStat, Speed: store.BaseStat, Tactics: store.BaseStat,
		CombatRating: store.CombatRating(store.BaseStat, store.BaseStat, store.BaseStat, store.BaseStat),
		MMR:          store.BaseMMR,
	}
}

// buildPenguinResponse assembles the full PenguinResponse for a user.
func (s *Server) buildPenguinResponse(r *http.Request, userID string) (penguinResponse, error) {
	ctx := r.Context()

	ps, err := s.store.GetPlayerStats(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		ps = defaultPlayerStats(userID)
	} else if err != nil {
		return penguinResponse{}, err
	}

	loadout, err := s.store.GetLoadout(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		loadout = store.Loadout{UserID: userID}
	} else if err != nil {
		return penguinResponse{}, err
	}

	inventory, err := s.store.ListInventory(ctx, userID)
	if err != nil {
		return penguinResponse{}, err
	}

	locked, err := s.isLoadoutLocked(r, userID)
	if err != nil {
		return penguinResponse{}, err
	}

	equippedBySlot := map[string]store.Item{}
	equippedItemIDs := map[string]bool{}
	for _, itemID := range []*string{
		loadout.HeadItemID, loadout.BodyItemID, loadout.GadgetItemID, loadout.TacticItemID,
	} {
		if itemID != nil {
			equippedItemIDs[*itemID] = true
		}
	}

	invDTOs := make([]inventoryItemDTO, 0, len(inventory))
	var equipped []store.Item
	for _, row := range inventory {
		isEquipped := equippedItemIDs[row.Item.ID]
		if isEquipped {
			equipped = append(equipped, row.Item)
			if row.Item.Slot != store.SlotTactic {
				it := row.Item
				equippedBySlot[row.Item.Slot] = it
			}
		}
		invDTOs = append(invDTOs, inventoryItemDTO{
			ID:       row.ID,
			ItemID:   row.Item.ID,
			Name:     row.Item.Name,
			Slot:     row.Item.Slot,
			Rarity:   row.Item.Rarity,
			AssetURL: row.Item.AssetURL,
			Stats: itemStatsDTO{
				Power:   row.Item.BasePower,
				Guard:   row.Item.BaseGuard,
				Speed:   row.Item.BaseSpeed,
				Tactics: row.Item.BaseTactics,
			},
			Effect:   row.Item.Effect,
			Equipped: isEquipped,
		})
	}

	// Visual layers: HEAD/BODY/GADGET only (TACTIC has no layer). Empty
	// slots are emitted with null itemName/assetUrl so the client renders
	// its graceful placeholder.
	layers := make([]layerDTO, 0, 3)
	for _, slot := range []string{store.SlotHead, store.SlotBody, store.SlotGadget} {
		l := layerDTO{Slot: slot}
		if it, ok := equippedBySlot[slot]; ok {
			l.AssetURL = it.AssetURL
			name := it.Name
			l.ItemName = &name
		}
		layers = append(layers, l)
	}

	return penguinResponse{
		Stats:         effectiveStats(ps, equipped),
		Layers:        layers,
		LoadoutLocked: locked,
		Inventory:     invDTOs,
	}, nil
}

// handleGetPenguin implements GET /api/v1/penguin.
func (s *Server) handleGetPenguin(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	resp, err := s.buildPenguinResponse(r, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

type optionalInventoryID struct {
	Present bool
	Value   *string
}

func (id *optionalInventoryID) UnmarshalJSON(data []byte) error {
	id.Present = true
	if bytes.Equal(bytes.TrimSpace(data), []byte("null")) {
		id.Value = nil
		return nil
	}

	var value string
	if err := json.Unmarshal(data, &value); err != nil {
		return err
	}
	id.Value = &value
	return nil
}

type loadoutRequest struct {
	HeadItemID   optionalInventoryID `json:"headItemId"`
	BodyItemID   optionalInventoryID `json:"bodyItemId"`
	GadgetItemID optionalInventoryID `json:"gadgetItemId"`
	TacticItemID optionalInventoryID `json:"tacticItemId"`
}

// handlePutLoadout implements PUT /api/v1/penguin/loadout.
func (s *Server) handlePutLoadout(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())

	// Idempotency-Key is required by the contract for money/state-changing
	// POSTs/PUTs. There is nothing to deduplicate yet (no ledger writes in
	// this phase), so the key is validated but not persisted.
	key := r.Header.Get("Idempotency-Key")
	if n := len(key); n < 8 || n > 128 {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "Idempotency-Key header required (8-128 chars)")
		return
	}

	locked, err := s.isLoadoutLocked(r, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if locked {
		writeError(w, http.StatusConflict, CodeLoadoutLocked, "loadout is locked for tonight's fight")
		return
	}

	var req loadoutRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	for _, id := range []*string{req.HeadItemID.Value, req.BodyItemID.Value, req.GadgetItemID.Value, req.TacticItemID.Value} {
		if id != nil && !isUUID(*id) {
			writeError(w, http.StatusBadRequest, CodeInvalidRequest, "item ids must be inventory row UUIDs")
			return
		}
	}

	_, err = s.store.SetLoadout(r.Context(), user.ID,
		store.LoadoutSlotUpdate{Present: req.HeadItemID.Present, InventoryID: req.HeadItemID.Value},
		store.LoadoutSlotUpdate{Present: req.BodyItemID.Present, InventoryID: req.BodyItemID.Value},
		store.LoadoutSlotUpdate{Present: req.GadgetItemID.Present, InventoryID: req.GadgetItemID.Value},
		store.LoadoutSlotUpdate{Present: req.TacticItemID.Present, InventoryID: req.TacticItemID.Value},
	)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		// Not found or owned by someone else; do not leak which.
		writeError(w, http.StatusNotFound, CodeNotFound, "inventory item not found")
		return
	case errors.Is(err, store.ErrSlotMismatch):
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "item does not fit the given slot")
		return
	case err != nil:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	resp, err := s.buildPenguinResponse(r, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

// isUUID accepts the canonical 8-4-4-4-12 hex form.
func isUUID(v string) bool {
	if len(v) != 36 {
		return false
	}
	for i, c := range v {
		switch i {
		case 8, 13, 18, 23:
			if c != '-' {
				return false
			}
		default:
			if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f' || c >= 'A' && c <= 'F') {
				return false
			}
		}
	}
	return true
}
