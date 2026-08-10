package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// Equipment slots and rarities (mirror items CHECK constraints and the
// EquipmentSlot/Rarity enums in packages/contracts/openapi.yaml).
const (
	SlotHead   = "HEAD"
	SlotBody   = "BODY"
	SlotGadget = "GADGET"
	SlotTactic = "TACTIC"

	RarityCommon    = "COMMON"
	RarityRare      = "RARE"
	RarityEpic      = "EPIC"
	RarityLegendary = "LEGENDARY"
)

// Base stats every new player starts with.
const (
	BaseLevel = 1
	BaseStat  = 5 // power, guard, speed, tactics
	BaseMMR   = 1000
)

// CombatRating aggregates (effective) stats into a single number used for
// matchmaking. Keep this the single source of truth for the formula.
func CombatRating(power, guard, speed, tactics int) int {
	return power + guard + speed + tactics
}

// Item is a row of the items catalog.
type Item struct {
	ID           string
	Name         string
	Slot         string
	Rarity       string
	AssetURL     *string
	BasePower    int
	BaseGuard    int
	BaseSpeed    int
	BaseTactics  int
	Effect       *string
	PriceCash    int
	PriceVoucher int
	Active       bool
}

// InventoryRow is an inventory entry joined with its catalog item.
type InventoryRow struct {
	ID         string
	AcquiredAt time.Time
	Item       Item
}

// Loadout is a row of the loadouts table. Item IDs are catalog item IDs
// (loadouts.*_item_id REFERENCES items(id)), NULL when the slot is empty.
type Loadout struct {
	UserID       string
	HeadItemID   *string
	BodyItemID   *string
	GadgetItemID *string
	TacticItemID *string
	UpdatedAt    time.Time
}

// PlayerStats is a row of the player_stats table (base stats, without any
// equipped item bonuses).
type PlayerStats struct {
	UserID       string
	Level        int
	XP           int64
	Power        int
	Guard        int
	Speed        int
	Tactics      int
	CombatRating int
	MMR          int
	UpdatedAt    time.Time
}

const itemColumns = `i.id, i.name, i.slot, i.rarity, i.asset_url,
	i.base_power, i.base_guard, i.base_speed, i.base_tactics,
	i.effect, i.price_cash, i.price_voucher, i.active`

// provisionNewPlayer creates the starter state for a freshly signed-up
// user inside the signup transaction: base player_stats, an empty loadout,
// and the starter inventory (every active COMMON item).
func provisionNewPlayer(ctx context.Context, tx pgx.Tx, userID string) error {
	if _, err := tx.Exec(ctx,
		`INSERT INTO player_stats (user_id, level, xp, power, guard, speed, tactics, combat_rating, mmr)
		 VALUES ($1, $2, 0, $3, $3, $3, $3, $4, $5)`,
		userID, BaseLevel, BaseStat, CombatRating(BaseStat, BaseStat, BaseStat, BaseStat), BaseMMR,
	); err != nil {
		return fmt.Errorf("store: insert player_stats: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO loadouts (user_id) VALUES ($1)`,
		userID,
	); err != nil {
		return fmt.Errorf("store: insert loadout: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO inventory (user_id, item_id)
		 SELECT $1, id FROM items WHERE rarity = $2 AND active = true
		 ON CONFLICT (user_id, item_id) DO NOTHING`,
		userID, RarityCommon,
	); err != nil {
		return fmt.Errorf("store: grant starter items: %w", err)
	}
	return nil
}

// GetPlayerStats fetches base stats for a user (pgx.ErrNoRows if the user
// predates penguin provisioning).
func (s *Store) GetPlayerStats(ctx context.Context, userID string) (PlayerStats, error) {
	var ps PlayerStats
	err := s.pool.QueryRow(ctx,
		`SELECT user_id, level, xp, power, guard, speed, tactics, combat_rating, mmr, updated_at
		 FROM player_stats WHERE user_id = $1`,
		userID,
	).Scan(&ps.UserID, &ps.Level, &ps.XP, &ps.Power, &ps.Guard, &ps.Speed, &ps.Tactics, &ps.CombatRating, &ps.MMR, &ps.UpdatedAt)
	if err != nil {
		return PlayerStats{}, err
	}
	return ps, nil
}

// GetLoadout fetches the user's loadout (pgx.ErrNoRows if never created).
func (s *Store) GetLoadout(ctx context.Context, userID string) (Loadout, error) {
	var l Loadout
	err := s.pool.QueryRow(ctx,
		`SELECT user_id, head_item_id, body_item_id, gadget_item_id, tactic_item_id, updated_at
		 FROM loadouts WHERE user_id = $1`,
		userID,
	).Scan(&l.UserID, &l.HeadItemID, &l.BodyItemID, &l.GadgetItemID, &l.TacticItemID, &l.UpdatedAt)
	if err != nil {
		return Loadout{}, err
	}
	return l, nil
}

// ListInventory returns the user's inventory joined with the catalog,
// ordered for stable responses.
func (s *Store) ListInventory(ctx context.Context, userID string) ([]InventoryRow, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT inv.id, inv.acquired_at, `+itemColumns+`
		 FROM inventory inv
		 JOIN items i ON i.id = inv.item_id
		 WHERE inv.user_id = $1
		 ORDER BY i.slot, i.rarity, i.name`,
		userID,
	)
	if err != nil {
		return nil, fmt.Errorf("store: list inventory: %w", err)
	}
	defer rows.Close()

	var out []InventoryRow
	for rows.Next() {
		var r InventoryRow
		if err := rows.Scan(&r.ID, &r.AcquiredAt, &r.Item.ID, &r.Item.Name, &r.Item.Slot, &r.Item.Rarity, &r.Item.AssetURL,
			&r.Item.BasePower, &r.Item.BaseGuard, &r.Item.BaseSpeed, &r.Item.BaseTactics,
			&r.Item.Effect, &r.Item.PriceCash, &r.Item.PriceVoucher, &r.Item.Active); err != nil {
			return nil, fmt.Errorf("store: scan inventory: %w", err)
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// GetInventoryRow fetches one inventory row owned by the user
// (pgx.ErrNoRows when it does not exist or belongs to someone else).
func (s *Store) GetInventoryRow(ctx context.Context, userID, inventoryID string) (InventoryRow, error) {
	var r InventoryRow
	err := s.pool.QueryRow(ctx,
		`SELECT inv.id, inv.acquired_at, `+itemColumns+`
		 FROM inventory inv
		 JOIN items i ON i.id = inv.item_id
		 WHERE inv.id = $1 AND inv.user_id = $2`,
		inventoryID, userID,
	).Scan(&r.ID, &r.AcquiredAt, &r.Item.ID, &r.Item.Name, &r.Item.Slot, &r.Item.Rarity, &r.Item.AssetURL,
		&r.Item.BasePower, &r.Item.BaseGuard, &r.Item.BaseSpeed, &r.Item.BaseTactics,
		&r.Item.Effect, &r.Item.PriceCash, &r.Item.PriceVoucher, &r.Item.Active)
	if err != nil {
		return InventoryRow{}, err
	}
	return r, nil
}

// ErrSlotMismatch is returned by SetLoadout when an item does not fit the
// slot it was assigned to.
var ErrSlotMismatch = errors.New("store: item does not fit loadout slot")

// LoadoutSlotUpdate distinguishes an omitted slot from an explicit null. An
// omitted slot is preserved, while a present slot with a nil InventoryID is
// unequipped.
type LoadoutSlotUpdate struct {
	Present     bool
	InventoryID *string
}

// SetLoadout updates the supplied slots inside one transaction. Non-nil
// InventoryIDs must reference rows owned by the user whose items match their
// slots. Omitted slots are preserved and combat_rating is recomputed from the
// complete resulting loadout.
func (s *Store) SetLoadout(ctx context.Context, userID string, head, body, gadget, tactic LoadoutSlotUpdate) (Loadout, error) {
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Loadout{}, fmt.Errorf("store: begin tx: %w", err)
	}
	defer tx.Rollback(ctx) //nolint:errcheck // no-op after Commit

	// Serialize changes per user. This also prevents concurrent first-time
	// partial updates from overwriting one another before a loadout row exists.
	var lockedUserID string
	if err := tx.QueryRow(ctx, `SELECT id FROM users WHERE id = $1 FOR UPDATE`, userID).Scan(&lockedUserID); err != nil {
		return Loadout{}, fmt.Errorf("store: lock user for loadout: %w", err)
	}

	itemIDs := map[string]*string{SlotHead: nil, SlotBody: nil, SlotGadget: nil, SlotTactic: nil}
	var current Loadout
	err = tx.QueryRow(ctx,
		`SELECT user_id, head_item_id, body_item_id, gadget_item_id, tactic_item_id, updated_at
		 FROM loadouts WHERE user_id = $1 FOR UPDATE`,
		userID,
	).Scan(&current.UserID, &current.HeadItemID, &current.BodyItemID, &current.GadgetItemID, &current.TacticItemID, &current.UpdatedAt)
	if err == nil {
		itemIDs[SlotHead] = current.HeadItemID
		itemIDs[SlotBody] = current.BodyItemID
		itemIDs[SlotGadget] = current.GadgetItemID
		itemIDs[SlotTactic] = current.TacticItemID
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return Loadout{}, fmt.Errorf("store: read current loadout: %w", err)
	}

	// Resolve each inventory row id to its catalog item, enforcing
	// ownership and slot fit.
	slotInputs := []struct {
		slot   string
		update LoadoutSlotUpdate
	}{
		{SlotHead, head}, {SlotBody, body}, {SlotGadget, gadget}, {SlotTactic, tactic},
	}
	for _, in := range slotInputs {
		if !in.update.Present {
			continue
		}
		if in.update.InventoryID == nil {
			itemIDs[in.slot] = nil
			continue
		}
		var it Item
		err := tx.QueryRow(ctx,
			`SELECT `+itemColumns+`
			 FROM inventory inv
			 JOIN items i ON i.id = inv.item_id
			 WHERE inv.id = $1 AND inv.user_id = $2`,
			*in.update.InventoryID, userID,
		).Scan(&it.ID, &it.Name, &it.Slot, &it.Rarity, &it.AssetURL,
			&it.BasePower, &it.BaseGuard, &it.BaseSpeed, &it.BaseTactics,
			&it.Effect, &it.PriceCash, &it.PriceVoucher, &it.Active)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return Loadout{}, pgx.ErrNoRows
			}
			return Loadout{}, fmt.Errorf("store: resolve loadout item: %w", err)
		}
		if it.Slot != in.slot {
			return Loadout{}, ErrSlotMismatch
		}
		id := it.ID
		itemIDs[in.slot] = &id
	}

	// Include preserved slots when recalculating the rating.
	var equipped []Item
	for _, slot := range []string{SlotHead, SlotBody, SlotGadget, SlotTactic} {
		itemID := itemIDs[slot]
		if itemID == nil {
			continue
		}
		var it Item
		if err := tx.QueryRow(ctx,
			`SELECT `+itemColumns+` FROM items i WHERE i.id = $1`, *itemID,
		).Scan(&it.ID, &it.Name, &it.Slot, &it.Rarity, &it.AssetURL,
			&it.BasePower, &it.BaseGuard, &it.BaseSpeed, &it.BaseTactics,
			&it.Effect, &it.PriceCash, &it.PriceVoucher, &it.Active); err != nil {
			return Loadout{}, fmt.Errorf("store: resolve equipped item: %w", err)
		}
		equipped = append(equipped, it)
	}

	var l Loadout
	err = tx.QueryRow(ctx,
		`INSERT INTO loadouts (user_id, head_item_id, body_item_id, gadget_item_id, tactic_item_id, updated_at)
		 VALUES ($1, $2, $3, $4, $5, now())
		 ON CONFLICT (user_id) DO UPDATE
		 SET head_item_id = $2, body_item_id = $3, gadget_item_id = $4, tactic_item_id = $5, updated_at = now()
		 RETURNING user_id, head_item_id, body_item_id, gadget_item_id, tactic_item_id, updated_at`,
		userID, itemIDs[SlotHead], itemIDs[SlotBody], itemIDs[SlotGadget], itemIDs[SlotTactic],
	).Scan(&l.UserID, &l.HeadItemID, &l.BodyItemID, &l.GadgetItemID, &l.TacticItemID, &l.UpdatedAt)
	if err != nil {
		return Loadout{}, fmt.Errorf("store: upsert loadout: %w", err)
	}

	// Keep the stored combat_rating in sync with what is equipped so
	// matchmaking snapshots can read it directly.
	var ps PlayerStats
	err = tx.QueryRow(ctx,
		`SELECT power, guard, speed, tactics FROM player_stats WHERE user_id = $1 FOR UPDATE`,
		userID,
	).Scan(&ps.Power, &ps.Guard, &ps.Speed, &ps.Tactics)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			// User predates provisioning; loadout saved, nothing to recompute.
			return l, tx.Commit(ctx)
		}
		return Loadout{}, fmt.Errorf("store: read stats for rating: %w", err)
	}
	power, guard, speed, tactics := ps.Power, ps.Guard, ps.Speed, ps.Tactics
	for _, it := range equipped {
		power += it.BasePower
		guard += it.BaseGuard
		speed += it.BaseSpeed
		tactics += it.BaseTactics
	}
	if _, err := tx.Exec(ctx,
		`UPDATE player_stats SET combat_rating = $2, updated_at = now() WHERE user_id = $1`,
		userID, CombatRating(power, guard, speed, tactics),
	); err != nil {
		return Loadout{}, fmt.Errorf("store: update combat_rating: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return Loadout{}, fmt.Errorf("store: commit loadout: %w", err)
	}
	return l, nil
}

// LoadoutLockExists reports whether a loadout_locks row exists for the
// user on the given (game-timezone) date.
func (s *Store) LoadoutLockExists(ctx context.Context, userID string, day time.Time) (bool, error) {
	var exists bool
	err := s.pool.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM loadout_locks WHERE user_id = $1 AND locked_for = $2)`,
		userID, day.Format("2006-01-02"),
	).Scan(&exists)
	if err != nil {
		return false, fmt.Errorf("store: check loadout lock: %w", err)
	}
	return exists, nil
}
