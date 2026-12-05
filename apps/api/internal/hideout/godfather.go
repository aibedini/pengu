package hideout

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// Godfather favours: the fighters of the district that controls the city
// (won the latest turf war) may each claim one favour until the next turf
// war settles. Favours give goods, crew or a raid shield. They never give
// coins or fight power: fights stay fair for real-money stakes.
const (
	FavorTribute  = "tribute"
	FavorShield   = "shield"
	FavorRecruits = "recruits"

	TributeBase      = 300 // fish
	TributePerWorks  = 100 // extra fish per district works level
	FavorShieldHours = 12
	FavorRecruitsN   = 10
)

// Favor describes one favour.
type Favor struct {
	Key         string `json:"key"`
	Name        string `json:"name"`
	Description string `json:"description"`
}

// Favors in display order.
var Favors = []Favor{
	{FavorTribute, "Tribute", "The shops of the city pay their respects: 300 fish + 100 per district works level, to your active hideout."},
	{FavorShield, "Protection", "Nobody dares touch the godfather's friends: all your hideouts are safe from raids for 12 hours."},
	{FavorRecruits, "Recruits", "Ten young penguins want to work for you: +10 crew in your active hideout (up to its housing)."},
}

// Errors returned by favours.
var (
	ErrNotGodfather = errors.New("hideout: your district does not control the city, or you did not fight for it")
	ErrFavorClaimed = errors.New("hideout: favour already claimed for this night")
	ErrUnknownFavor = errors.New("hideout: unknown favour")
)

// Godfather is the favour screen.
type Godfather struct {
	Night        *string `json:"night"`      // latest settled turf night (YYYY-MM-DD)
	DistrictID   *int    `json:"districtId"` // district that controls the city
	DistrictName *string `json:"districtName"`
	Eligible     bool    `json:"eligible"` // the player fought for it and won
	Claimed      *string `json:"claimed"`  // favour already taken for that night
	Favors       []Favor `json:"favors"`
}

func (s *Service) godfather(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, userID string) (Godfather, time.Time, error) {
	g := Godfather{Favors: Favors}
	var night time.Time
	var did int
	var dname string
	err := q.QueryRow(ctx, `SELECT r.night, r.district_id, d.name FROM turf_results r JOIN districts d ON d.id = r.district_id
		WHERE r.won ORDER BY r.night DESC, r.district_id LIMIT 1`).Scan(&night, &did, &dname)
	if errors.Is(err, pgx.ErrNoRows) {
		return g, night, nil
	}
	if err != nil {
		return g, night, fmt.Errorf("hideout: city holder: %w", err)
	}
	// Ties can crown several districts; take the night only.
	n := night.Format("2006-01-02")
	g.Night, g.DistrictID, g.DistrictName = &n, &did, &dname
	if err := q.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM turf_members WHERE night = $1 AND user_id = $2 AND outcome = 'WON')`,
		night, userID).Scan(&g.Eligible); err != nil {
		return g, night, fmt.Errorf("hideout: favour eligibility: %w", err)
	}
	var claimed string
	err = q.QueryRow(ctx, `SELECT favor FROM godfather_favors WHERE user_id = $1 AND night = $2`, userID, night).Scan(&claimed)
	if err == nil {
		g.Claimed = &claimed
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return g, night, fmt.Errorf("hideout: favour claimed: %w", err)
	}
	return g, night, nil
}

// GodfatherStatus returns the favour screen for the player.
func (s *Service) GodfatherStatus(ctx context.Context, userID string) (Godfather, error) {
	g, _, err := s.godfather(ctx, s.pool, userID)
	return g, err
}

// ClaimFavor grants one favour for the latest turf night.
func (s *Service) ClaimFavor(ctx context.Context, userID, favor string) (Godfather, error) {
	known := false
	for _, f := range Favors {
		known = known || f.Key == favor
	}
	if !known {
		return Godfather{}, ErrUnknownFavor
	}
	now := s.now()
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Godfather{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	c, err := s.lockHideoutByUser(ctx, tx, userID, now)
	if err != nil {
		return Godfather{}, err
	}
	g, night, err := s.godfather(ctx, tx, userID)
	if err != nil {
		return Godfather{}, err
	}
	if !g.Eligible {
		return Godfather{}, ErrNotGodfather
	}
	if g.Claimed != nil {
		return Godfather{}, ErrFavorClaimed
	}
	if err := s.syncStock(ctx, tx, c, now); err != nil {
		return Godfather{}, err
	}
	switch favor {
	case FavorTribute:
		var works int
		if err := tx.QueryRow(ctx, `SELECT works_level FROM districts WHERE id = $1`, *g.DistrictID).Scan(&works); err != nil {
			return Godfather{}, err
		}
		c.stock[Fish] += (TributeBase + TributePerWorks*int64(works)) * Milli
		if err := s.persistStock(ctx, tx, c); err != nil {
			return Godfather{}, err
		}
	case FavorShield:
		if _, err := tx.Exec(ctx, `UPDATE hideouts SET shield_until = GREATEST(COALESCE(shield_until, $2), $2) WHERE user_id = $1`,
			userID, now.Add(FavorShieldHours*time.Hour)); err != nil {
			return Godfather{}, fmt.Errorf("hideout: favour shield: %w", err)
		}
	case FavorRecruits:
		room := CrewCap(c.levels()) - c.crew.Total
		if room <= 0 {
			return Godfather{}, ErrCrewHousing
		}
		c.crew.Total += min(room, FavorRecruitsN)
		if err := persistCrew(ctx, tx, c); err != nil {
			return Godfather{}, err
		}
	}
	tag, err := tx.Exec(ctx, `INSERT INTO godfather_favors (user_id, night, favor, claimed_at) VALUES ($1, $2, $3, $4)
		ON CONFLICT DO NOTHING`, userID, night, favor, now)
	if err != nil {
		return Godfather{}, fmt.Errorf("hideout: favour: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return Godfather{}, ErrFavorClaimed
	}
	g.Claimed = &favor
	return g, tx.Commit(ctx)
}
