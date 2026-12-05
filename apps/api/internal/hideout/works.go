package hideout

import (
	"context"
	"errors"
	"fmt"
	"math"

	"github.com/jackc/pgx/v5"
)

// District works balance.
const (
	WorksMaxLevel    = 20
	WorksPctPerLevel = 5 // district-good production bonus per level
	worksBase        = 2000.0
	worksGrowth      = 1.5

	// MinDonation keeps the donation log meaningful.
	MinDonation = 10
	// MaxDonation bounds one request.
	MaxDonation = 1_000_000
)

// worksLevelKey carries the district works level inside Levels.
const worksLevelKey = "district:works"

// WorksCost is the fish the district must pool to reach level.
func WorksCost(level int) int64 {
	return int64(math.Round(worksBase * math.Pow(worksGrowth, float64(level-1))))
}

// Errors returned by Donate.
var (
	ErrBadDonation = errors.New("hideout: donation must be between the minimum and maximum")
	ErrWorksMaxed  = errors.New("hideout: district works are at max level")
)

// Donor is one family's total contribution.
type Donor struct {
	Username string `json:"username"`
	Fish     int64  `json:"fish"`
}

// Works is a district's shared project as one player sees it.
type Works struct {
	DistrictID   int     `json:"districtId"`
	DistrictName string  `json:"districtName"`
	Racket       string  `json:"racket"`
	Level        int     `json:"level"`
	MaxLevel     int     `json:"maxLevel"`
	Progress     int64   `json:"progress"`
	NextCost     *int64  `json:"nextCost"`
	BonusPct     int     `json:"bonusPct"`
	NextBonusPct int     `json:"nextBonusPct"`
	MyFish       int64   `json:"myFish"`
	TopDonors    []Donor `json:"topDonors"`
}

func (s *Service) works(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, userID string, districtID int) (Works, error) {
	w := Works{DistrictID: districtID, MaxLevel: WorksMaxLevel, TopDonors: []Donor{}}
	if err := q.QueryRow(ctx,
		`SELECT d.name, d.racket, d.works_level, d.works_progress,
		        COALESCE((SELECT fish_total FROM district_donations WHERE district_id = d.id AND user_id = $2), 0)
		   FROM districts d WHERE d.id = $1`, districtID, userID).
		Scan(&w.DistrictName, &w.Racket, &w.Level, &w.Progress, &w.MyFish); err != nil {
		return Works{}, fmt.Errorf("hideout: works: %w", err)
	}
	w.BonusPct = w.Level * WorksPctPerLevel
	if w.Level < WorksMaxLevel {
		c := WorksCost(w.Level + 1)
		w.NextCost = &c
		w.NextBonusPct = (w.Level + 1) * WorksPctPerLevel
	}
	rows, err := q.Query(ctx,
		`SELECT u.username, dd.fish_total FROM district_donations dd JOIN users u ON u.id = dd.user_id
		  WHERE dd.district_id = $1 AND dd.fish_total > 0 ORDER BY dd.fish_total DESC, dd.updated_at LIMIT 10`, districtID)
	if err != nil {
		return Works{}, fmt.Errorf("hideout: donors: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var d Donor
		if err := rows.Scan(&d.Username, &d.Fish); err != nil {
			return Works{}, err
		}
		w.TopDonors = append(w.TopDonors, d)
	}
	return w, rows.Err()
}

// DistrictWorks returns the player's district project.
func (s *Service) DistrictWorks(ctx context.Context, userID string) (Works, error) {
	if err := s.Ensure(ctx, userID); err != nil {
		return Works{}, err
	}
	var districtID int
	if err := s.pool.QueryRow(ctx, `SELECT district_id FROM hideouts WHERE user_id = $1 ORDER BY selected_at DESC, is_home DESC LIMIT 1`, userID).Scan(&districtID); err != nil {
		return Works{}, fmt.Errorf("hideout: district of user: %w", err)
	}
	return s.works(ctx, s.pool, userID, districtID)
}

// Donate pays fish from the player's hideout into their district works and
// levels the works up as often as the pool allows. Lock order: hideout row,
// then district row (the same order everywhere that takes both).
//
// A level-up raises production for every hideout in the district from the
// moment each one next settles its stock; stock already accrued is not
// recomputed. Goods are capped by storage, so the gap is small and only
// ever in the players' favour.
func (s *Service) Donate(ctx context.Context, userID string, fish int64) (Works, bool, error) {
	if fish < MinDonation || fish > MaxDonation {
		return Works{}, false, ErrBadDonation
	}
	now := s.now()
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Works{}, false, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	c, err := s.lockHideoutByUser(ctx, tx, userID, now)
	if err != nil {
		return Works{}, false, err
	}
	if err := s.syncStock(ctx, tx, c, now); err != nil {
		return Works{}, false, err
	}
	var level int
	var progress int64
	if err := tx.QueryRow(ctx, `SELECT works_level, works_progress FROM districts WHERE id = $1 FOR UPDATE`, c.districtID).
		Scan(&level, &progress); err != nil {
		return Works{}, false, fmt.Errorf("hideout: lock district: %w", err)
	}
	if level >= WorksMaxLevel {
		return Works{}, false, ErrWorksMaxed
	}
	cost := Cost{Fish: fish}
	if !CanAfford(c.stock, cost) {
		return Works{}, false, ErrInsufficientStock
	}
	c.stock = Pay(c.stock, cost)
	if err := s.persistStock(ctx, tx, c); err != nil {
		return Works{}, false, err
	}
	progress += fish
	leveled := false
	for level < WorksMaxLevel && progress >= WorksCost(level+1) {
		progress -= WorksCost(level + 1)
		level++
		leveled = true
	}
	if level >= WorksMaxLevel {
		progress = 0 // nothing left to pay for; the surplus is the district's gift
	}
	if _, err := tx.Exec(ctx, `UPDATE districts SET works_level = $2, works_progress = $3 WHERE id = $1`,
		c.districtID, level, progress); err != nil {
		return Works{}, false, fmt.Errorf("hideout: update works: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO district_donations (district_id, user_id, fish_total, updated_at) VALUES ($1, $2, $3, $4)
		 ON CONFLICT (district_id, user_id) DO UPDATE SET fish_total = district_donations.fish_total + EXCLUDED.fish_total,
		   updated_at = EXCLUDED.updated_at`, c.districtID, userID, fish, now); err != nil {
		return Works{}, false, fmt.Errorf("hideout: record donation: %w", err)
	}
	w, err := s.works(ctx, tx, userID, c.districtID)
	if err != nil {
		return Works{}, false, err
	}
	return w, leveled, tx.Commit(ctx)
}
