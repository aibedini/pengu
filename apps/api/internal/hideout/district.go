package hideout

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// Errors returned by MoveDistrict.
var (
	ErrUnknownDistrict = errors.New("hideout: unknown district")
	ErrSameDistrict    = errors.New("hideout: already in that district")
	ErrMoveCooldown    = errors.New("hideout: moved too recently")
)

// MoveCooldownError carries when the next move is allowed.
type MoveCooldownError struct{ Until time.Time }

func (e MoveCooldownError) Error() string { return ErrMoveCooldown.Error() }
func (e MoveCooldownError) Unwrap() error { return ErrMoveCooldown }

// syncStock accrues goods up to now and persists them, so a change that
// alters production (a district move) starts from a settled stock.
func (s *Service) syncStock(ctx context.Context, tx pgx.Tx, c *hideoutRow, now time.Time) error {
	if _, err := s.completeDue(ctx, tx, c, now, now); err != nil {
		return err
	}
	levels := c.levels()
	c.stock = Accrue(c.stock, ProductionPerHour(levels, c.racket), StorageCap(levels)*Milli, c.resourcesAt, now)
	if now.After(c.resourcesAt) {
		c.resourcesAt = now
	}
	return s.persistStock(ctx, tx, c)
}

// MoveDistrict moves the family's home hideout to another district (its team in turf
// wars). Tonight's team is already frozen at lock, so a move only counts
// from the next lock. Moves are limited to one per cooldown.
func (s *Service) MoveDistrict(ctx context.Context, userID string, districtID int, cooldown time.Duration) (View, error) {
	now := s.now()
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return View{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	c, err := s.lockHome(ctx, tx, userID, now)
	if err != nil {
		return View{}, err
	}
	if c.districtID == districtID {
		return View{}, ErrSameDistrict
	}
	var taken bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM hideouts WHERE user_id = $1 AND district_id = $2)`,
		userID, districtID).Scan(&taken); err != nil {
		return View{}, fmt.Errorf("hideout: own district: %w", err)
	}
	if taken {
		return View{}, ErrSameDistrict // the family already runs its other hideout there
	}
	var name, racket string
	var worksLevel int
	if err := tx.QueryRow(ctx, `SELECT name, racket, works_level FROM districts WHERE id = $1`, districtID).Scan(&name, &racket, &worksLevel); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return View{}, ErrUnknownDistrict
		}
		return View{}, fmt.Errorf("hideout: district: %w", err)
	}
	var changedAt *time.Time
	if err := tx.QueryRow(ctx, `SELECT district_changed_at FROM hideouts WHERE id = $1`, c.id).Scan(&changedAt); err != nil {
		return View{}, fmt.Errorf("hideout: last move: %w", err)
	}
	if changedAt != nil && now.Before(changedAt.Add(cooldown)) {
		return View{}, MoveCooldownError{Until: changedAt.Add(cooldown)}
	}
	if err := s.syncStock(ctx, tx, c, now); err != nil {
		return View{}, err
	}
	if _, err := tx.Exec(ctx,
		`UPDATE hideouts SET district_id = $2, district_changed_at = $3 WHERE id = $1`, c.id, districtID, now); err != nil {
		return View{}, fmt.Errorf("hideout: move: %w", err)
	}
	c.districtID, c.districtName, c.racket, c.worksLevel = districtID, name, racket, worksLevel
	v, err := s.view(ctx, tx, c, now)
	if err != nil {
		return View{}, err
	}
	return v, tx.Commit(ctx)
}

// AddGoods credits goods to a player's hideout (rewards from streaks,
// missions and achievements). Rewards may push stock above the stash cap;
// accrual then pauses until it drops below. Creates the hideout if needed.
func (s *Service) AddGoods(ctx context.Context, tx pgx.Tx, userID string, goods map[string]int64) error {
	now := s.now()
	c, err := s.lockHideoutByUser(ctx, tx, userID, now)
	if err != nil {
		return err
	}
	if err := s.syncStock(ctx, tx, c, now); err != nil {
		return err
	}
	for k, units := range goods {
		if _, ok := c.stock[k]; !ok || units < 0 {
			return fmt.Errorf("hideout: invalid reward %s=%d", k, units)
		}
		c.stock[k] += units * Milli
	}
	return s.persistStock(ctx, tx, c)
}

// TakeGoods removes goods from the player's active hideout inside the caller's
// tx (bounties, fees). ErrInsufficientStock when any is short.
func (s *Service) TakeGoods(ctx context.Context, tx pgx.Tx, userID string, goods map[string]int64) error {
	now := s.now()
	c, err := s.lockHideoutByUser(ctx, tx, userID, now)
	if err != nil {
		return err
	}
	if err := s.syncStock(ctx, tx, c, now); err != nil {
		return err
	}
	for k, units := range goods {
		if _, ok := c.stock[k]; !ok || units < 0 {
			return fmt.Errorf("hideout: invalid cost %s=%d", k, units)
		}
		if c.stock[k] < units*Milli {
			return ErrInsufficientStock
		}
	}
	for k, units := range goods {
		c.stock[k] -= units * Milli
	}
	return s.persistStock(ctx, tx, c)
}

// Ensure sets up the player's hideout (and so their district, their
// turf-war team) if they don't have one yet. Cheap when it exists.
func (s *Service) Ensure(ctx context.Context, userID string) error {
	var exists bool
	if err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM hideouts WHERE user_id = $1)`, userID).Scan(&exists); err != nil {
		return fmt.Errorf("hideout: ensure: %w", err)
	}
	if exists {
		return nil
	}
	_, err := s.Get(ctx, userID)
	return err
}
