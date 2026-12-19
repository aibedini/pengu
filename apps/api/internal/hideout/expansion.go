package hideout

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// Expansion balance.
const (
	MaxHideouts        = 2
	ExpansionMinHQ     = 6    // home headquarters level needed for a second hideout
	ExpansionFish      = 4000 // fish paid from the active hideout
	ExpansionGood      = 1000 // district good of the active hideout, paid too
	TransferFeePct     = 5    // goods lost on the way between own hideouts
	MaxTransferPerGood = 100000
	maxHideoutName     = 24
)

// Errors returned by expansion.
var (
	ErrMaxHideouts     = errors.New("hideout: the family already runs the maximum number of hideouts")
	ErrExpansionLocked = errors.New("hideout: needs headquarters 6 and the franchise research")
	ErrDistrictTaken   = errors.New("hideout: the family already has a hideout in that district")
	ErrNotYourHideout  = errors.New("hideout: not your hideout")
	ErrBadTransfer     = errors.New("hideout: invalid transfer")
	ErrBadName         = errors.New("hideout: name must be 1-24 characters")
)

// Summary is one of the player's hideouts in the switcher.
type Summary struct {
	ID           string    `json:"id"`
	Name         string    `json:"name"`
	DistrictID   int       `json:"districtId"`
	DistrictName string    `json:"districtName"`
	Racket       string    `json:"racket"`
	IsHome       bool      `json:"isHome"`
	Active       bool      `json:"active"`
	Headquarters int       `json:"headquarters"`
	SelectedAt   time.Time `json:"selectedAt"`
}

// Expansion is the switcher view: the player's hideouts and whether a new
// one can be founded.
type Expansion struct {
	Hideouts    []Summary `json:"hideouts"`
	Max         int       `json:"max"`
	CanFound    bool      `json:"canFound"`
	MinHQ       int       `json:"minHeadquarters"`
	Tech        string    `json:"tech"`
	Cost        Cost      `json:"cost"` // "racket" = the active hideout's district good
	TransferFee int       `json:"transferFeePct"`
}

// Hideouts lists the player's hideouts, active first.
func (s *Service) Hideouts(ctx context.Context, userID string) (Expansion, error) {
	if err := s.Ensure(ctx, userID); err != nil {
		return Expansion{}, err
	}
	rows, err := s.pool.Query(ctx, `
		SELECT h.id, h.name, d.id, d.name, d.racket, h.is_home, h.selected_at,
		       COALESCE((SELECT level FROM hideout_buildings WHERE hideout_id = h.id AND building = 'headquarters'), 0),
		       EXISTS (SELECT 1 FROM hideout_research r WHERE r.hideout_id = h.id AND r.tech = $2),
		       (SELECT count(*) FROM hideout_research r WHERE r.hideout_id = h.id AND r.tech IN ($3, $4))
		  FROM hideouts h JOIN districts d ON d.id = h.district_id
		 WHERE h.user_id = $1 ORDER BY h.selected_at DESC, h.is_home DESC`, userID, TechFranchise, TechEmpire, TechDynasty)
	if err != nil {
		return Expansion{}, fmt.Errorf("hideout: list: %w", err)
	}
	defer rows.Close()
	e := Expansion{Max: MaxHideouts, MinHQ: ExpansionMinHQ, Tech: TechFranchise, TransferFee: TransferFeePct,
		Cost: Cost{Fish: ExpansionFish, "racket": ExpansionGood}}
	homeReady := false
	for rows.Next() {
		var h Summary
		var franchise bool
		var extra int
		if err := rows.Scan(&h.ID, &h.Name, &h.DistrictID, &h.DistrictName, &h.Racket, &h.IsHome, &h.SelectedAt,
			&h.Headquarters, &franchise, &extra); err != nil {
			return Expansion{}, err
		}
		if h.IsHome {
			e.Max = MaxHideouts + extra
		}
		h.Active = len(e.Hideouts) == 0
		if h.IsHome && h.Headquarters >= ExpansionMinHQ && franchise {
			homeReady = true
		}
		e.Hideouts = append(e.Hideouts, h)
	}
	e.CanFound = homeReady && len(e.Hideouts) < e.Max
	// Each new hideout costs more than the last.
	if n := int64(len(e.Hideouts)); n > 1 {
		e.Cost = Cost{Fish: ExpansionFish * n, "racket": ExpansionGood * n}
	}
	return e, rows.Err()
}

// Found opens a new hideout in another district. The home hideout needs
// headquarters ExpansionMinHQ and the franchise research; the price is paid
// from the active hideout. The new hideout becomes the active one.
func (s *Service) Found(ctx context.Context, userID string, districtID int, name string) (View, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		name = "Branch"
	}
	if len([]rune(name)) > maxHideoutName {
		return View{}, ErrBadName
	}
	now := s.now()
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return View{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	home, err := s.lockHome(ctx, tx, userID, now)
	if err != nil {
		return View{}, err
	}
	active, err := s.lockHideoutByUser(ctx, tx, userID, now)
	if err != nil {
		return View{}, err
	}
	if active.id == home.id {
		active = home
	}
	var count int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM hideouts WHERE user_id = $1`, userID).Scan(&count); err != nil {
		return View{}, err
	}
	hl := home.levels()
	if count >= MaxHideouts+bonuses(hl).Hideouts {
		return View{}, ErrMaxHideouts
	}
	if hl[Headquarters] < ExpansionMinHQ || !Researched(hl, TechFranchise) {
		return View{}, ErrExpansionLocked
	}
	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM districts WHERE id = $1)`, districtID).Scan(&exists); err != nil {
		return View{}, err
	}
	if !exists {
		return View{}, ErrUnknownDistrict
	}
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM hideouts WHERE user_id = $1 AND district_id = $2)`,
		userID, districtID).Scan(&exists); err != nil {
		return View{}, err
	}
	if exists {
		return View{}, ErrDistrictTaken
	}
	if err := s.syncStock(ctx, tx, active, now); err != nil {
		return View{}, err
	}
	mult := int64(max(1, count))
	cost := Cost{Fish: ExpansionFish * mult, active.racket: ExpansionGood * mult}
	if !CanAfford(active.stock, cost) {
		return View{}, ErrInsufficientStock
	}
	active.stock = Pay(active.stock, cost)
	if err := s.persistStock(ctx, tx, active); err != nil {
		return View{}, err
	}
	var id string
	if err := tx.QueryRow(ctx,
		`INSERT INTO hideouts (user_id, district_id, name, fish_milli, resources_at, is_home, selected_at)
		 VALUES ($1, $2, $3, $4, $5, false, $5) RETURNING id`,
		userID, districtID, name, int64(StartingFish)*Milli, now).Scan(&id); err != nil {
		return View{}, fmt.Errorf("hideout: found: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO hideout_buildings (hideout_id, slot, building, level) VALUES ($1, $2, $3, 1)`,
		id, HeadquartersSlot, Headquarters); err != nil {
		return View{}, fmt.Errorf("hideout: found headquarters: %w", err)
	}
	c, err := s.lockHideoutByUser(ctx, tx, userID, now)
	if err != nil {
		return View{}, err
	}
	v, err := s.view(ctx, tx, c, now)
	if err != nil {
		return View{}, err
	}
	return v, tx.Commit(ctx)
}

// Select makes one of the player's hideouts the active one.
func (s *Service) Select(ctx context.Context, userID, hideoutID string) (View, error) {
	tag, err := s.pool.Exec(ctx,
		`UPDATE hideouts SET selected_at = clock_timestamp() WHERE id = $1 AND user_id = $2`, hideoutID, userID)
	if err != nil {
		return View{}, fmt.Errorf("hideout: select: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return View{}, ErrNotYourHideout
	}
	return s.Get(ctx, userID)
}

// Transfer ships goods from the active hideout to another of the player's
// hideouts. TransferFeePct of each good (rounded up) is lost on the way.
// Goods may land above the destination's storage cap, as with trades.
func (s *Service) Transfer(ctx context.Context, userID, toID string, goods map[string]int64) (View, error) {
	if len(goods) == 0 {
		return View{}, ErrBadTransfer
	}
	for k, v := range goods {
		if v <= 0 || v > MaxTransferPerGood || k == Knowhow {
			return View{}, ErrBadTransfer
		}
		if !isGood(k) {
			return View{}, ErrBadTransfer
		}
	}
	now := s.now()
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return View{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	var fromID string
	if err := tx.QueryRow(ctx, `SELECT id FROM hideouts WHERE user_id = $1 ORDER BY selected_at DESC, is_home DESC LIMIT 1`,
		userID).Scan(&fromID); err != nil {
		return View{}, fmt.Errorf("hideout: active: %w", err)
	}
	if fromID == toID {
		return View{}, ErrBadTransfer
	}
	// Lock both in id order so two opposite transfers cannot deadlock.
	first, second := fromID, toID
	if second < first {
		first, second = second, first
	}
	rows := map[string]*hideoutRow{}
	for _, id := range []string{first, second} {
		h, err := s.lockHideoutByID(ctx, tx, id)
		if err != nil || h.userID != userID {
			return View{}, ErrNotYourHideout
		}
		if err := s.syncStock(ctx, tx, h, now); err != nil {
			return View{}, err
		}
		rows[id] = h
	}
	from, to := rows[fromID], rows[toID]
	cost := Cost(goods)
	if !CanAfford(from.stock, cost) {
		return View{}, ErrInsufficientStock
	}
	from.stock = Pay(from.stock, cost)
	for k, v := range goods {
		fee := (v*TransferFeePct + 99) / 100
		to.stock[k] += (v - fee) * Milli
	}
	for _, h := range []*hideoutRow{from, to} {
		if err := s.persistStock(ctx, tx, h); err != nil {
			return View{}, err
		}
	}
	v, err := s.view(ctx, tx, from, now)
	if err != nil {
		return View{}, err
	}
	return v, tx.Commit(ctx)
}

func isGood(k string) bool {
	for _, r := range AllResources {
		if r == k {
			return true
		}
	}
	return false
}
