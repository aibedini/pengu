package family

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"pengu/internal/hideout"
	"pengu/internal/social"
)

// Roles and what each may do. The boss may do everything.
const (
	PermRequests = "requests" // answer join requests
	PermKick     = "kick"
	PermSettings = "settings"
	PermRoles    = "roles"
	PermPacts    = "pacts"
)

var rolePerms = map[string][]string{
	RoleBoss:      {PermRequests, PermKick, PermSettings, PermRoles, PermPacts},
	RoleUnderboss: {PermRequests, PermKick, PermSettings, PermPacts},
	RoleRecruiter: {PermRequests},
	RoleDiplomat:  {PermPacts},
}

// roleCaps is how many members may hold each limited role.
var roleCaps = map[string]int{RoleUnderboss: MaxUnderbosses, RoleRecruiter: 3, RoleDiplomat: 2}

// Perms lists what a role may do.
func Perms(role string) []string {
	if p := rolePerms[role]; p != nil {
		return p
	}
	return []string{}
}

// Can reports whether a role holds a permission.
func Can(role, perm string) bool {
	for _, p := range rolePerms[role] {
		if p == perm {
			return true
		}
	}
	return false
}

// Pacts («پیمان»): two families promise not to rob or spy on each other.
// One side asks, the other accepts; either side may end it at any time.

const MaxPacts = 3

var (
	ErrPactSelf    = errors.New("family: cannot make a pact with yourself")
	ErrPactExists  = errors.New("family: a pact or request already exists")
	ErrTooManyPact = errors.New("family: too many pacts")
)

type PactFamily struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Tag  string `json:"tag"`
}

type Pact struct {
	ID       string     `json:"id"`
	Family   PactFamily `json:"family"`
	Status   string     `json:"status"` // PENDING or ACTIVE
	Incoming bool       `json:"incoming"`
	Since    time.Time  `json:"since"`
}

// notifyOfficers tells every member of a family who may handle pacts.
func notifyOfficers(ctx context.Context, tx pgx.Tx, familyID, kind string, payload map[string]any) error {
	rows, err := tx.Query(ctx, `SELECT user_id FROM family_members WHERE family_id = $1 AND role IN ('BOSS', 'UNDERBOSS', 'DIPLOMAT')`, familyID)
	if err != nil {
		return err
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		ids = append(ids, id)
	}
	rows.Close()
	for _, id := range ids {
		if err := social.Notify(ctx, tx, id, kind, payload); err != nil {
			return err
		}
	}
	return nil
}

func familyName(ctx context.Context, db q, id string) string {
	var n string
	_ = db.QueryRow(ctx, `SELECT name::text FROM families WHERE id = $1`, id).Scan(&n)
	return n
}

// ProposePact asks another family for a pact.
func (s *Service) ProposePact(ctx context.Context, userID, otherID string) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	fid, _, err := officer(ctx, tx, userID, PermPacts)
	if err != nil {
		return err
	}
	if fid == otherID {
		return ErrPactSelf
	}
	if familyName(ctx, tx, otherID) == "" {
		return ErrNotFound
	}
	var n int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM family_pacts WHERE from_family = $1 OR (to_family = $1 AND status = 'ACTIVE')`, fid).Scan(&n); err != nil {
		return err
	}
	if n >= MaxPacts {
		return ErrTooManyPact
	}
	if _, err := tx.Exec(ctx, `INSERT INTO family_pacts (from_family, to_family) VALUES ($1, $2)`, fid, otherID); err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23505" {
			return ErrPactExists
		}
		return err
	}
	if err := notifyOfficers(ctx, tx, otherID, "pact_request", map[string]any{"family": familyName(ctx, tx, fid)}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// AcceptPact accepts a pact the family was asked for.
func (s *Service) AcceptPact(ctx context.Context, userID, pactID string) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	fid, _, err := officer(ctx, tx, userID, PermPacts)
	if err != nil {
		return err
	}
	var from string
	if err := tx.QueryRow(ctx, `SELECT from_family FROM family_pacts WHERE id = $1 AND to_family = $2 AND status = 'PENDING' FOR UPDATE`, pactID, fid).Scan(&from); err != nil {
		return ErrNotFound
	}
	var n int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM family_pacts WHERE status = 'ACTIVE' AND (from_family = $1 OR to_family = $1)`, fid).Scan(&n); err != nil {
		return err
	}
	if n >= MaxPacts {
		return ErrTooManyPact
	}
	if _, err := tx.Exec(ctx, `UPDATE family_pacts SET status = 'ACTIVE', accepted_at = now() WHERE id = $1`, pactID); err != nil {
		return err
	}
	if err := notifyOfficers(ctx, tx, from, "pact_accepted", map[string]any{"family": familyName(ctx, tx, fid)}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// EndPact declines a request, takes one back or ends an active pact.
func (s *Service) EndPact(ctx context.Context, userID, pactID string) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	fid, _, err := officer(ctx, tx, userID, PermPacts)
	if err != nil {
		return err
	}
	var from, to, status string
	if err := tx.QueryRow(ctx, `DELETE FROM family_pacts WHERE id = $1 AND (from_family = $2 OR to_family = $2) RETURNING from_family, to_family, status`,
		pactID, fid).Scan(&from, &to, &status); err != nil {
		return ErrNotFound
	}
	other := from
	if other == fid {
		other = to
	}
	if status == "ACTIVE" {
		if err := notifyOfficers(ctx, tx, other, "pact_ended", map[string]any{"family": familyName(ctx, tx, fid)}); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func (s *Service) pacts(ctx context.Context, fid string) ([]Pact, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT p.id, f.id, f.name::text, f.tag::text, p.status, p.to_family = $1, COALESCE(p.accepted_at, p.created_at)
		  FROM family_pacts p JOIN families f ON f.id = CASE WHEN p.from_family = $1 THEN p.to_family ELSE p.from_family END
		 WHERE p.from_family = $1 OR p.to_family = $1
		 ORDER BY p.status, p.created_at`, fid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Pact{}
	for rows.Next() {
		var p Pact
		if err := rows.Scan(&p.ID, &p.Family.ID, &p.Family.Name, &p.Family.Tag, &p.Status, &p.Incoming, &p.Since); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// Blocks («بلوک‌های محله»): every district has six blocks. On Monday the
// three best families of the district last week take them (3, 2 and 1
// blocks); each member of a holding family may collect BlockFish fish per
// block once a game day.

const (
	DistrictBlocks = 6
	BlockFish      = 60
)

var blockShares = []int{3, 2, 1}

// boundedScoreSQL is weekScoreSQL limited to [from, to).
var boundedScoreSQL = regexp.MustCompile(`(\w+)\.created_at >= \$%\[2\]d`).
	ReplaceAllString(weekScoreSQL, `$1.created_at >= $$%[2]d AND $1.created_at < $$%[3]d`)

var (
	ErrNoBlocks      = errors.New("family: your family holds no blocks this week")
	ErrBlocksClaimed = errors.New("family: today's block money is already collected")
)

type Block struct {
	Block  int         `json:"block"`
	Family *PactFamily `json:"family"`
	Mine   bool        `json:"mine"`
}

type Blocks struct {
	Week        time.Time `json:"week"`
	Blocks      []Block   `json:"blocks"`
	Held        int       `json:"held"`
	FishPer     int       `json:"fishPerBlock"`
	ClaimedDay  bool      `json:"claimedToday"`
	NextChangAt time.Time `json:"changesAt"`
}

// ensureBlocks hands out this week's blocks of a district once.
func (s *Service) ensureBlocks(ctx context.Context, district int) error {
	week := s.weekStart()
	var n int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM district_blocks WHERE district_id = $1 AND week = $2::date`, district, week.Format("2006-01-02")).Scan(&n); err != nil {
		return err
	}
	if n > 0 {
		return nil
	}
	rows, err := s.pool.Query(ctx, fmt.Sprintf(`
		SELECT id FROM (
		  SELECT f.id, (SELECT COALESCE(sum(%s), 0) FROM family_members fm WHERE fm.family_id = f.id) AS score
		    FROM families f WHERE f.district_id = $1) x
		 WHERE score > 0 ORDER BY score DESC, id LIMIT 3`, fmt.Sprintf(boundedScoreSQL, "fm.user_id", 2, 3)), district, week.AddDate(0, 0, -7), week)
	if err != nil {
		return err
	}
	var top []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		top = append(top, id)
	}
	rows.Close()
	block := 1
	for i, fid := range top {
		for k := 0; k < blockShares[i]; k++ {
			if _, err := s.pool.Exec(ctx, `INSERT INTO district_blocks (district_id, week, block, family_id) VALUES ($1, $2::date, $3, $4) ON CONFLICT DO NOTHING`,
				district, week.Format("2006-01-02"), block, fid); err != nil {
				return err
			}
			block++
		}
	}
	for ; block <= DistrictBlocks; block++ {
		if _, err := s.pool.Exec(ctx, `INSERT INTO district_blocks (district_id, week, block) VALUES ($1, $2::date, $3) ON CONFLICT DO NOTHING`,
			district, week.Format("2006-01-02"), block); err != nil {
			return err
		}
	}
	return nil
}

// DistrictBlocksOf returns this week's blocks of the family's district.
func (s *Service) DistrictBlocksOf(ctx context.Context, userID string) (Blocks, error) {
	fid, _, err := membership(ctx, s.pool, userID, false)
	if err != nil {
		return Blocks{}, err
	}
	var district int
	if err := s.pool.QueryRow(ctx, `SELECT district_id FROM families WHERE id = $1`, fid).Scan(&district); err != nil {
		return Blocks{}, err
	}
	if err := s.ensureBlocks(ctx, district); err != nil {
		return Blocks{}, err
	}
	week := s.weekStart()
	out := Blocks{Week: week, FishPer: BlockFish, NextChangAt: week.AddDate(0, 0, 7), Blocks: []Block{}}
	rows, err := s.pool.Query(ctx, `SELECT b.block, f.id, f.name::text, f.tag::text FROM district_blocks b LEFT JOIN families f ON f.id = b.family_id
		WHERE b.district_id = $1 AND b.week = $2::date ORDER BY b.block`, district, week.Format("2006-01-02"))
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var b Block
		var id, name, tag *string
		if err := rows.Scan(&b.Block, &id, &name, &tag); err != nil {
			return out, err
		}
		if id != nil {
			b.Family = &PactFamily{ID: *id, Name: *name, Tag: *tag}
			b.Mine = *id == fid
			if b.Mine {
				out.Held++
			}
		}
		out.Blocks = append(out.Blocks, b)
	}
	_ = s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM family_block_claims WHERE user_id = $1 AND day = $2::date)`, userID, s.today()).Scan(&out.ClaimedDay)
	return out, rows.Err()
}

// ClaimBlocks pays today's block money into the active hideout.
func (s *Service) ClaimBlocks(ctx context.Context, userID string) (int, error) {
	b, err := s.DistrictBlocksOf(ctx, userID)
	if err != nil {
		return 0, err
	}
	if b.Held == 0 {
		return 0, ErrNoBlocks
	}
	fid, _, err := membership(ctx, s.pool, userID, false)
	if err != nil {
		return 0, err
	}
	fish := b.Held * BlockFish
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	tag, err := tx.Exec(ctx, `INSERT INTO family_block_claims (user_id, day, family_id, fish) VALUES ($1, $2::date, $3, $4) ON CONFLICT DO NOTHING`,
		userID, s.today(), fid, fish)
	if err != nil {
		return 0, err
	}
	if tag.RowsAffected() == 0 {
		return 0, ErrBlocksClaimed
	}
	if err := s.hideout.AddGoods(ctx, tx, userID, map[string]int64{hideout.Fish: int64(fish)}); err != nil {
		return 0, err
	}
	return fish, tx.Commit(ctx)
}
