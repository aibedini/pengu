// Package family runs player-made families: small groups (up to 30) inside
// a district, with their own chat, build help and a weekly ranking.
//
// A family lives in one district. Members must have their home hideout in
// that district; moving district means leaving the family first. Nothing
// here ever touches coins.
package family

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"pengu/internal/hideout"
	"pengu/internal/social"
)

// Rules.
const (
	MaxMembers     = 30
	MaxUnderbosses = 2
	MinFoundLevel  = 3 // Soldier rank
	// Help: each help cuts 3% of the build's full time, at least 60 s, at
	// most 10 helps per request. A helper gets fish for the first 10 helps
	// of a game day.
	HelpCutPct        = 3
	HelpMinCut        = 60 * time.Second
	HelpMaxPerRequest = 10
	HelpRewardFish    = 5
	HelpRewardsPerDay = 10
)

// Roles.
const (
	RoleBoss      = "BOSS"
	RoleUnderboss = "UNDERBOSS"
	RoleMember    = "MEMBER"
	// RoleRecruiter answers join requests; RoleDiplomat handles pacts.
	RoleRecruiter = "RECRUITER"
	RoleDiplomat  = "DIPLOMAT"
)

// Errors (the API maps them to codes).
var (
	ErrNotInFamily        = errors.New("family: not in a family")
	ErrAlreadyIn          = errors.New("family: already in a family")
	ErrNameTaken          = errors.New("family: name or tag taken")
	ErrBadName            = errors.New("family: bad name or tag")
	ErrLevelTooLow        = errors.New("family: level too low to found")
	ErrFull               = errors.New("family: family is full")
	ErrWrongDistrict      = errors.New("family: family is in another district")
	ErrNotFound           = errors.New("family: not found")
	ErrNotAllowed         = errors.New("family: not allowed for your role")
	ErrNoRequest          = errors.New("family: no such request")
	ErrBossMustHandOver   = errors.New("family: the boss must hand over first")
	ErrNoBuild            = errors.New("family: no running build")
	ErrAlreadyAsked       = errors.New("family: help already asked for this build")
	ErrAlreadyHelped      = errors.New("family: already helped")
	ErrHelpDone           = errors.New("family: this request is fully helped")
	ErrOwnRequest         = errors.New("family: cannot help yourself")
	ErrTooManyUnderbosses = errors.New("family: too many underbosses")
)

// Service runs families.
type Service struct {
	pool    *pgxpool.Pool
	hideout *hideout.Service
	loc     *time.Location
	now     func() time.Time
}

// New builds the service.
func New(pool *pgxpool.Pool, hs *hideout.Service, loc *time.Location) *Service {
	if loc == nil {
		loc = time.UTC
	}
	return &Service{pool: pool, hideout: hs, loc: loc, now: time.Now}
}

// Summary is a family as lists show it.
type Summary struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	Tag          string `json:"tag"`
	DistrictID   int    `json:"districtId"`
	DistrictName string `json:"districtName"`
	Open         bool   `json:"open"`
	Motto        string `json:"motto"`
	Members      int    `json:"members"`
	MaxMembers   int    `json:"maxMembers"`
	WeekScore    int    `json:"weekScore"`
	Requested    bool   `json:"requested"` // the viewer asked to join
}

// Member is one member row.
type Member struct {
	UserID    string    `json:"-"`
	Username  string    `json:"username"`
	Role      string    `json:"role"`
	Level     int       `json:"level"`
	WeekScore int       `json:"weekScore"`
	JoinedAt  time.Time `json:"joinedAt"`
	Me        bool      `json:"me"`
}

// Request is someone waiting to join.
type Request struct {
	Username  string    `json:"username"`
	Level     int       `json:"level"`
	CreatedAt time.Time `json:"createdAt"`
}

// HelpRequest is a member's build waiting for help.
type HelpRequest struct {
	ID         string    `json:"id"`
	Username   string    `json:"username"`
	Building   string    `json:"building"`
	Level      int       `json:"level"`
	FinishesAt time.Time `json:"finishesAt"`
	Helps      int       `json:"helps"`
	MaxHelps   int       `json:"maxHelps"`
	Mine       bool      `json:"mine"`
	Helped     bool      `json:"helped"` // the viewer already helped
}

// Mine is the viewer's family screen.
type Mine struct {
	Family      *Summary      `json:"family"`
	Role        string        `json:"role,omitempty"`
	Perms       []string      `json:"perms"`
	Pacts       []Pact        `json:"pacts"`
	Members     []Member      `json:"members"`
	Requests    []Request     `json:"requests"`
	Help        []HelpRequest `json:"help"`
	HelpsToday  int           `json:"helpsToday"`
	HelpRewards int           `json:"helpRewardsPerDay"`
	HelpFish    int           `json:"helpRewardFish"`
	Rank        int           `json:"rank"` // weekly rank among all families (0 when none)
	CanFound    bool          `json:"canFound"`
	FoundLevel  int           `json:"foundLevel"`
	MyRequests  []string      `json:"myRequests"` // family ids I asked to join
}

type q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
	Query(context.Context, string, ...any) (pgx.Rows, error)
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
}

func (s *Service) today() string { return s.now().In(s.loc).Format("2006-01-02") }

// weekStart is Monday of the current game week.
func (s *Service) weekStart() time.Time {
	l := s.now().In(s.loc)
	d := time.Date(l.Year(), l.Month(), l.Day(), 0, 0, 0, 0, s.loc)
	return d.AddDate(0, 0, -((int(d.Weekday()) + 6) % 7))
}

// weekScoreSQL scores a member's week: 3 per night win, 1 per night draw,
// 1 per street win, 2 per raid won, 1 per help given.
const weekScoreSQL = `(
	  3 * (SELECT count(*) FROM fight_players fp JOIN fights f ON f.id = fp.fight_id
	        WHERE fp.user_id = %[1]s AND fp.result = 'WIN' AND f.created_at >= $%[2]d)
	+ 1 * (SELECT count(*) FROM fight_players fp JOIN fights f ON f.id = fp.fight_id
	        WHERE fp.user_id = %[1]s AND fp.result = 'DRAW' AND f.created_at >= $%[2]d)
	+ 1 * (SELECT count(*) FROM street_fights sf WHERE sf.user_id = %[1]s AND sf.result = 'WIN' AND sf.created_at >= $%[2]d)
	+ 2 * (SELECT count(*) FROM raids r WHERE r.attacker_id = %[1]s AND r.won AND r.created_at >= $%[2]d)
	+ 1 * (SELECT count(*) FROM family_helps fh WHERE fh.helper_id = %[1]s AND fh.created_at >= $%[2]d)
)::int`

func scoreOf(col string, arg int) string { return fmt.Sprintf(weekScoreSQL, col, arg) }

var tagRe = regexp.MustCompile(`^[\p{L}\p{N}]{2,4}$`)

func cleanName(name, tag string) (string, string, error) {
	name = strings.Join(strings.Fields(name), " ")
	tag = strings.TrimSpace(tag)
	if n := utf8.RuneCountInString(name); n < 3 || n > 24 || !tagRe.MatchString(tag) {
		return "", "", ErrBadName
	}
	for _, r := range name {
		if r < ' ' {
			return "", "", ErrBadName
		}
	}
	return name, tag, nil
}

// homeDistrict returns the player's home district.
func homeDistrict(ctx context.Context, db q, userID string) (int, error) {
	var d int
	err := db.QueryRow(ctx, `SELECT district_id FROM hideouts WHERE user_id = $1 AND is_home`, userID).Scan(&d)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, ErrWrongDistrict
	}
	return d, err
}

func level(ctx context.Context, db q, userID string) int {
	var l int
	if err := db.QueryRow(ctx, `SELECT level FROM player_stats WHERE user_id = $1`, userID).Scan(&l); err != nil {
		return 1
	}
	return l
}

// membership returns the player's family id and role.
func membership(ctx context.Context, db q, userID string, lock bool) (string, string, error) {
	sql := `SELECT family_id, role FROM family_members WHERE user_id = $1`
	if lock {
		sql += ` FOR UPDATE`
	}
	var id, role string
	err := db.QueryRow(ctx, sql, userID).Scan(&id, &role)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", ErrNotInFamily
	}
	return id, role, err
}

// FamilyOf returns the player's family id ("" when none).
func (s *Service) FamilyOf(ctx context.Context, userID string) (string, error) {
	id, _, err := membership(ctx, s.pool, userID, false)
	if errors.Is(err, ErrNotInFamily) {
		return "", nil
	}
	return id, err
}

// Create founds a family in the founder's home district; the founder is boss.
func (s *Service) Create(ctx context.Context, userID, name, tag, motto string, open bool) (Mine, error) {
	name, tag, err := cleanName(name, tag)
	if err != nil {
		return Mine{}, err
	}
	motto = strings.TrimSpace(motto)
	if utf8.RuneCountInString(motto) > 120 {
		return Mine{}, ErrBadName
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Mine{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	if _, _, err := membership(ctx, tx, userID, true); err == nil {
		return Mine{}, ErrAlreadyIn
	} else if !errors.Is(err, ErrNotInFamily) {
		return Mine{}, err
	}
	if level(ctx, tx, userID) < MinFoundLevel {
		return Mine{}, ErrLevelTooLow
	}
	district, err := homeDistrict(ctx, tx, userID)
	if err != nil {
		return Mine{}, err
	}
	var id string
	err = tx.QueryRow(ctx,
		`INSERT INTO families (name, tag, district_id, open, motto) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
		name, strings.ToUpper(tag), district, open, motto).Scan(&id)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return Mine{}, ErrNameTaken
	}
	if err != nil {
		return Mine{}, fmt.Errorf("family: create: %w", err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO family_members (user_id, family_id, role) VALUES ($1, $2, 'BOSS')`, userID, id); err != nil {
		return Mine{}, fmt.Errorf("family: add boss: %w", err)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM family_requests WHERE user_id = $1`, userID); err != nil {
		return Mine{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Mine{}, err
	}
	return s.Mine(ctx, userID)
}

// Join joins an open family, or files a request for a closed one. It
// returns joined=true when the player is now a member.
func (s *Service) Join(ctx context.Context, userID, familyID string) (bool, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	if _, _, err := membership(ctx, tx, userID, true); err == nil {
		return false, ErrAlreadyIn
	} else if !errors.Is(err, ErrNotInFamily) {
		return false, err
	}
	var district int
	var open bool
	err = tx.QueryRow(ctx, `SELECT district_id, open FROM families WHERE id = $1 FOR UPDATE`, familyID).Scan(&district, &open)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, ErrNotFound
	}
	if err != nil {
		return false, err
	}
	home, err := homeDistrict(ctx, tx, userID)
	if err != nil {
		return false, err
	}
	if home != district {
		return false, ErrWrongDistrict
	}
	if !open {
		if _, err := tx.Exec(ctx, `INSERT INTO family_requests (family_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, familyID, userID); err != nil {
			return false, err
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO notifications (user_id, kind, payload)
			SELECT fm.user_id, 'family_request', jsonb_build_object('from', u.username)
			  FROM family_members fm, users u
			 WHERE fm.family_id = $1 AND fm.role IN ('BOSS', 'UNDERBOSS', 'RECRUITER') AND u.id = $2`, familyID, userID); err != nil {
			return false, err
		}
		return false, tx.Commit(ctx)
	}
	if err := addMember(ctx, tx, familyID, userID); err != nil {
		return false, err
	}
	return true, tx.Commit(ctx)
}

// addMember adds a player to a (locked) family, checking room.
func addMember(ctx context.Context, tx pgx.Tx, familyID, userID string) error {
	var n int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM family_members WHERE family_id = $1`, familyID).Scan(&n); err != nil {
		return err
	}
	if n >= MaxMembers {
		return ErrFull
	}
	if _, err := tx.Exec(ctx, `INSERT INTO family_members (user_id, family_id) VALUES ($1, $2)`, userID, familyID); err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return ErrAlreadyIn
		}
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM family_requests WHERE user_id = $1`, userID); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `
		INSERT INTO notifications (user_id, kind, payload)
		SELECT fm.user_id, 'family_joined', jsonb_build_object('who', u.username, 'family', f.name)
		  FROM family_members fm JOIN families f ON f.id = fm.family_id, users u
		 WHERE fm.family_id = $1 AND u.id = $2`, familyID, userID)
	return err
}

// CancelRequest withdraws the player's join request.
func (s *Service) CancelRequest(ctx context.Context, userID, familyID string) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM family_requests WHERE family_id = $1 AND user_id = $2`, familyID, userID)
	return err
}

// officer loads the caller's family with a row lock and checks the role.
func officer(ctx context.Context, tx pgx.Tx, userID string, perm string) (string, string, error) {
	fid, role, err := membership(ctx, tx, userID, true)
	if err != nil {
		return "", "", err
	}
	if !Can(role, perm) {
		return "", "", ErrNotAllowed
	}
	if _, err := tx.Exec(ctx, `SELECT 1 FROM families WHERE id = $1 FOR UPDATE`, fid); err != nil {
		return "", "", err
	}
	return fid, role, nil
}

func userByName(ctx context.Context, db q, username string) (string, error) {
	var id string
	err := db.QueryRow(ctx, `SELECT id FROM users WHERE username = $1`, username).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrNotFound
	}
	return id, err
}

// Answer accepts or declines a join request (boss or underboss).
func (s *Service) Answer(ctx context.Context, userID, username string, accept bool) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	fid, _, err := officer(ctx, tx, userID, PermRequests)
	if err != nil {
		return err
	}
	who, err := userByName(ctx, tx, username)
	if err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `DELETE FROM family_requests WHERE family_id = $1 AND user_id = $2`, fid, who)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNoRequest
	}
	if accept {
		var district int
		if err := tx.QueryRow(ctx, `SELECT district_id FROM families WHERE id = $1`, fid).Scan(&district); err != nil {
			return err
		}
		if home, err := homeDistrict(ctx, tx, who); err != nil || home != district {
			return ErrWrongDistrict
		}
		if err := addMember(ctx, tx, fid, who); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

// Leave leaves the family. A boss with other members must hand over first;
// a boss alone closes the family.
func (s *Service) Leave(ctx context.Context, userID string) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	fid, role, err := membership(ctx, tx, userID, true)
	if err != nil {
		return err
	}
	if role == RoleBoss {
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM family_members WHERE family_id = $1`, fid).Scan(&n); err != nil {
			return err
		}
		if n > 1 {
			return ErrBossMustHandOver
		}
		if _, err := tx.Exec(ctx, `DELETE FROM families WHERE id = $1`, fid); err != nil {
			return err
		}
		return tx.Commit(ctx)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM family_members WHERE user_id = $1`, userID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// SetRole changes a member's role (boss only). Making someone BOSS hands
// the family over: the old boss becomes underboss.
func (s *Service) SetRole(ctx context.Context, userID, username, role string) error {
	if _, ok := roleCaps[role]; !ok && role != RoleBoss && role != RoleMember {
		return ErrNotAllowed
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	fid, _, err := officer(ctx, tx, userID, PermRoles)
	if err != nil {
		return err
	}
	who, err := userByName(ctx, tx, username)
	if err != nil {
		return err
	}
	if who == userID {
		return ErrNotAllowed
	}
	var theirFamily string
	if err := tx.QueryRow(ctx, `SELECT family_id FROM family_members WHERE user_id = $1`, who).Scan(&theirFamily); err != nil || theirFamily != fid {
		return ErrNotFound
	}
	if limit, ok := roleCaps[role]; ok {
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM family_members WHERE family_id = $1 AND role = $3 AND user_id <> $2`, fid, who, role).Scan(&n); err != nil {
			return err
		}
		if n >= limit {
			return ErrTooManyUnderbosses
		}
	}
	if role == RoleBoss {
		if _, err := tx.Exec(ctx, `UPDATE family_members SET role = 'UNDERBOSS' WHERE user_id = $1`, userID); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE family_members SET role = $2 WHERE user_id = $1`, who, role); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// Kick removes a member. Underbosses may kick members; the boss anyone.
func (s *Service) Kick(ctx context.Context, userID, username string) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	fid, myRole, err := officer(ctx, tx, userID, PermKick)
	if err != nil {
		return err
	}
	who, err := userByName(ctx, tx, username)
	if err != nil {
		return err
	}
	var theirFamily, theirRole string
	if err := tx.QueryRow(ctx, `SELECT family_id, role FROM family_members WHERE user_id = $1`, who).Scan(&theirFamily, &theirRole); err != nil || theirFamily != fid {
		return ErrNotFound
	}
	if who == userID || theirRole == RoleBoss || (myRole == RoleUnderboss && theirRole != RoleMember) {
		return ErrNotAllowed
	}
	if _, err := tx.Exec(ctx, `DELETE FROM family_members WHERE user_id = $1`, who); err != nil {
		return err
	}
	if err := social.Notify(ctx, tx, who, "family_kicked", map[string]any{}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// Settings changes open/motto (boss or underboss).
func (s *Service) Settings(ctx context.Context, userID string, open bool, motto string) error {
	motto = strings.TrimSpace(motto)
	if utf8.RuneCountInString(motto) > 120 {
		return ErrBadName
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	fid, _, err := officer(ctx, tx, userID, PermSettings)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE families SET open = $2, motto = $3 WHERE id = $1`, fid, open, motto); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// List returns families of a district (the viewer's home district when 0),
// best of the week first, matching q in name or tag.
func (s *Service) List(ctx context.Context, userID string, district int, search string) ([]Summary, error) {
	if district == 0 {
		d, err := homeDistrict(ctx, s.pool, userID)
		if err != nil {
			return nil, err
		}
		district = d
	}
	rows, err := s.pool.Query(ctx, `
		SELECT f.id, f.name::text, f.tag::text, f.district_id, d.name, f.open, f.motto,
		       (SELECT count(*) FROM family_members m WHERE m.family_id = f.id),
		       COALESCE((SELECT sum(`+scoreOf("m.user_id", 2)+`) FROM family_members m WHERE m.family_id = f.id), 0)::int,
		       EXISTS (SELECT 1 FROM family_requests r WHERE r.family_id = f.id AND r.user_id = $4)
		  FROM families f JOIN districts d ON d.id = f.district_id
		 WHERE f.district_id = $1 AND ($3 = '' OR f.name ILIKE '%' || $3 || '%' OR f.tag ILIKE $3)
		 ORDER BY 9 DESC, f.created_at LIMIT 50`, district, s.weekStart(), search, userID)
	if err != nil {
		return nil, fmt.Errorf("family: list: %w", err)
	}
	return scanSummaries(rows)
}

func scanSummaries(rows pgx.Rows) ([]Summary, error) {
	defer rows.Close()
	out := []Summary{}
	for rows.Next() {
		var f Summary
		if err := rows.Scan(&f.ID, &f.Name, &f.Tag, &f.DistrictID, &f.DistrictName, &f.Open, &f.Motto, &f.Members, &f.WeekScore, &f.Requested); err != nil {
			return nil, err
		}
		f.MaxMembers = MaxMembers
		out = append(out, f)
	}
	return out, rows.Err()
}

// Top returns the week's best families of the whole city.
func (s *Service) Top(ctx context.Context, limit int) ([]Summary, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT f.id, f.name::text, f.tag::text, f.district_id, d.name, f.open, f.motto,
		       (SELECT count(*) FROM family_members m WHERE m.family_id = f.id),
		       COALESCE((SELECT sum(`+scoreOf("m.user_id", 1)+`) FROM family_members m WHERE m.family_id = f.id), 0)::int,
		       false
		  FROM families f JOIN districts d ON d.id = f.district_id
		 ORDER BY 9 DESC, f.created_at LIMIT $2`, s.weekStart(), limit)
	if err != nil {
		return nil, fmt.Errorf("family: top: %w", err)
	}
	return scanSummaries(rows)
}

// Mine returns the viewer's family screen (Family nil when not in one).
func (s *Service) Mine(ctx context.Context, userID string) (Mine, error) {
	m := Mine{Members: []Member{}, Requests: []Request{}, Help: []HelpRequest{}, MyRequests: []string{},
		HelpRewards: HelpRewardsPerDay, HelpFish: HelpRewardFish, FoundLevel: MinFoundLevel}
	fid, role, err := membership(ctx, s.pool, userID, false)
	if errors.Is(err, ErrNotInFamily) {
		m.CanFound = level(ctx, s.pool, userID) >= MinFoundLevel
		rows, err := s.pool.Query(ctx, `SELECT family_id FROM family_requests WHERE user_id = $1`, userID)
		if err != nil {
			return m, err
		}
		defer rows.Close()
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				return m, err
			}
			m.MyRequests = append(m.MyRequests, id)
		}
		return m, rows.Err()
	}
	if err != nil {
		return m, err
	}
	m.Role = role
	week := s.weekStart()
	var f Summary
	err = s.pool.QueryRow(ctx, `
		SELECT f.id, f.name::text, f.tag::text, f.district_id, d.name, f.open, f.motto
		  FROM families f JOIN districts d ON d.id = f.district_id WHERE f.id = $1`, fid).
		Scan(&f.ID, &f.Name, &f.Tag, &f.DistrictID, &f.DistrictName, &f.Open, &f.Motto)
	if err != nil {
		return m, err
	}
	f.MaxMembers = MaxMembers
	rows, err := s.pool.Query(ctx, `
		SELECT m.user_id, u.username, m.role, COALESCE(ps.level, 1), `+scoreOf("m.user_id", 2)+`, m.joined_at
		  FROM family_members m JOIN users u ON u.id = m.user_id LEFT JOIN player_stats ps ON ps.user_id = m.user_id
		 WHERE m.family_id = $1
		 ORDER BY CASE m.role WHEN 'BOSS' THEN 0 WHEN 'UNDERBOSS' THEN 1 WHEN 'MEMBER' THEN 3 ELSE 2 END, 5 DESC, m.joined_at`, fid, week)
	if err != nil {
		return m, err
	}
	for rows.Next() {
		var mb Member
		if err := rows.Scan(&mb.UserID, &mb.Username, &mb.Role, &mb.Level, &mb.WeekScore, &mb.JoinedAt); err != nil {
			rows.Close()
			return m, err
		}
		mb.Me = mb.UserID == userID
		f.WeekScore += mb.WeekScore
		m.Members = append(m.Members, mb)
	}
	rows.Close()
	f.Members = len(m.Members)
	m.Family = &f

	m.Perms = Perms(role)
	if m.Pacts, err = s.pacts(ctx, fid); err != nil {
		return m, err
	}
	if Can(role, PermRequests) {
		rows, err := s.pool.Query(ctx, `
			SELECT u.username, COALESCE(ps.level, 1), r.created_at FROM family_requests r
			  JOIN users u ON u.id = r.user_id LEFT JOIN player_stats ps ON ps.user_id = r.user_id
			 WHERE r.family_id = $1 ORDER BY r.created_at`, fid)
		if err != nil {
			return m, err
		}
		for rows.Next() {
			var r Request
			if err := rows.Scan(&r.Username, &r.Level, &r.CreatedAt); err != nil {
				rows.Close()
				return m, err
			}
			m.Requests = append(m.Requests, r)
		}
		rows.Close()
	}
	if m.Help, err = s.helpRequests(ctx, fid, userID); err != nil {
		return m, err
	}
	_ = s.pool.QueryRow(ctx, `SELECT count(*) FROM family_helps WHERE helper_id = $1 AND day = $2`, userID, s.today()).Scan(&m.HelpsToday)
	// Weekly rank: how many families scored more, plus one.
	top, err := s.Top(ctx, 1000)
	if err == nil {
		for i, t := range top {
			if t.ID == fid {
				m.Rank = i + 1
				break
			}
		}
	}
	return m, nil
}

func (s *Service) helpRequests(ctx context.Context, familyID, viewer string) ([]HelpRequest, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT r.id, u.username, b.building, b.target_level, b.finishes_at, r.helps, r.max_helps, r.user_id = $2,
		       EXISTS (SELECT 1 FROM family_helps h WHERE h.request_id = r.id AND h.helper_id = $2)
		  FROM family_help_requests r
		  JOIN build_queue b ON b.id = r.queue_id AND b.status = 'BUILDING' AND b.finishes_at > now()
		  JOIN users u ON u.id = r.user_id
		 WHERE r.family_id = $1 AND r.helps < r.max_helps
		 ORDER BY r.created_at DESC LIMIT 40`, familyID, viewer)
	if err != nil {
		return nil, fmt.Errorf("family: help list: %w", err)
	}
	defer rows.Close()
	out := []HelpRequest{}
	for rows.Next() {
		var h HelpRequest
		if err := rows.Scan(&h.ID, &h.Username, &h.Building, &h.Level, &h.FinishesAt, &h.Helps, &h.MaxHelps, &h.Mine, &h.Helped); err != nil {
			return nil, err
		}
		out = append(out, h)
	}
	return out, rows.Err()
}

// OpenHelpCount is how many requests the viewer could still help.
func (s *Service) OpenHelpCount(ctx context.Context, userID string) (int, error) {
	fid, _, err := membership(ctx, s.pool, userID, false)
	if errors.Is(err, ErrNotInFamily) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	var n int
	err = s.pool.QueryRow(ctx, `
		SELECT count(*) FROM family_help_requests r
		  JOIN build_queue b ON b.id = r.queue_id AND b.status = 'BUILDING' AND b.finishes_at > now()
		 WHERE r.family_id = $1 AND r.user_id <> $2 AND r.helps < r.max_helps
		   AND NOT EXISTS (SELECT 1 FROM family_helps h WHERE h.request_id = r.id AND h.helper_id = $2)`, fid, userID).Scan(&n)
	return n, err
}

// AskHelp asks the family to help the player's running build in their
// active hideout.
func (s *Service) AskHelp(ctx context.Context, userID string) error {
	fid, _, err := membership(ctx, s.pool, userID, false)
	if err != nil {
		return err
	}
	var queueID string
	err = s.pool.QueryRow(ctx, `
		SELECT b.id FROM build_queue b JOIN hideouts h ON h.id = b.hideout_id
		 WHERE h.user_id = $1 AND b.status = 'BUILDING' AND b.finishes_at > now()
		 ORDER BY h.selected_at DESC, b.finishes_at LIMIT 1`, userID).Scan(&queueID)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNoBuild
	}
	if err != nil {
		return err
	}
	tag, err := s.pool.Exec(ctx, `
		INSERT INTO family_help_requests (family_id, user_id, queue_id, max_helps)
		VALUES ($1, $2, $3, LEAST($4, GREATEST((SELECT count(*) - 1 FROM family_members WHERE family_id = $1), 1)))
		ON CONFLICT (queue_id) DO NOTHING`, fid, userID, queueID, HelpMaxPerRequest)
	if err != nil {
		return fmt.Errorf("family: ask help: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrAlreadyAsked
	}
	return nil
}

// HelpResult says what a help did.
type HelpResult struct {
	CutSeconds int64 `json:"cutSeconds"`
	RewardFish int   `json:"rewardFish"`
	HelpsToday int   `json:"helpsToday"`
}

// Help helps one request: cuts the build's time and maybe rewards fish.
func (s *Service) Help(ctx context.Context, userID, requestID string) (HelpResult, error) {
	var res HelpResult
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return res, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	fid, _, err := membership(ctx, tx, userID, false)
	if err != nil {
		return res, err
	}
	var reqFamily, owner, queueID string
	var helps, maxHelps int
	var started, finishes time.Time
	err = tx.QueryRow(ctx, `
		SELECT r.family_id, r.user_id, r.queue_id, r.helps, r.max_helps, b.started_at, b.finishes_at
		  FROM family_help_requests r JOIN build_queue b ON b.id = r.queue_id AND b.status = 'BUILDING'
		 WHERE r.id = $1 FOR UPDATE OF r`, requestID).Scan(&reqFamily, &owner, &queueID, &helps, &maxHelps, &started, &finishes)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && reqFamily != fid) {
		return res, ErrNotFound
	}
	if err != nil {
		return res, err
	}
	if owner == userID {
		return res, ErrOwnRequest
	}
	if helps >= maxHelps || !finishes.After(s.now()) {
		return res, ErrHelpDone
	}
	day := s.today()
	tag, err := tx.Exec(ctx, `INSERT INTO family_helps (request_id, helper_id, day) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, requestID, userID, day)
	if err != nil {
		return res, err
	}
	if tag.RowsAffected() == 0 {
		return res, ErrAlreadyHelped
	}
	if _, err := tx.Exec(ctx, `UPDATE family_help_requests SET helps = helps + 1 WHERE id = $1`, requestID); err != nil {
		return res, err
	}
	cut := finishes.Sub(started) * HelpCutPct / 100
	if cut < HelpMinCut {
		cut = HelpMinCut
	}
	newFinish, err := s.hideout.SpeedUp(ctx, tx, queueID, cut)
	if err != nil {
		return res, err
	}
	res.CutSeconds = int64(finishes.Sub(newFinish).Seconds())
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM family_helps WHERE helper_id = $1 AND day = $2`, userID, day).Scan(&res.HelpsToday); err != nil {
		return res, err
	}
	if res.HelpsToday <= HelpRewardsPerDay {
		if err := s.hideout.AddGoods(ctx, tx, userID, map[string]int64{hideout.Fish: HelpRewardFish}); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return res, err
		}
		res.RewardFish = HelpRewardFish
	}
	if err := social.Notify(ctx, tx, owner, "family_help", map[string]any{"from": usernameOf(ctx, tx, userID), "seconds": res.CutSeconds}); err != nil {
		return res, err
	}
	return res, tx.Commit(ctx)
}

func usernameOf(ctx context.Context, db q, userID string) string {
	var n string
	_ = db.QueryRow(ctx, `SELECT username FROM users WHERE id = $1`, userID).Scan(&n)
	return n
}

// ChatMessage is one family chat line.
type ChatMessage struct {
	ID        int64     `json:"id"`
	From      string    `json:"from"`
	Body      string    `json:"body"`
	Mine      bool      `json:"mine"`
	CreatedAt time.Time `json:"createdAt"`
}

// Chat returns family messages after id (the newest 50 when after is 0).
func (s *Service) Chat(ctx context.Context, userID string, after int64) ([]ChatMessage, error) {
	fid, _, err := membership(ctx, s.pool, userID, false)
	if err != nil {
		return nil, err
	}
	rows, err := s.pool.Query(ctx, `
		SELECT * FROM (
			SELECT m.id, COALESCE(u.username, ''), m.body, m.sender_id = $2, m.created_at
			  FROM family_messages m LEFT JOIN users u ON u.id = m.sender_id
			 WHERE m.family_id = $1 AND m.id > $3 ORDER BY m.id DESC LIMIT 50
		) t ORDER BY 1`, fid, userID, after)
	if err != nil {
		return nil, fmt.Errorf("family: chat: %w", err)
	}
	defer rows.Close()
	out := []ChatMessage{}
	for rows.Next() {
		var c ChatMessage
		var mine *bool
		if err := rows.Scan(&c.ID, &c.From, &c.Body, &mine, &c.CreatedAt); err != nil {
			return nil, err
		}
		c.Mine = mine != nil && *mine
		out = append(out, c)
	}
	return out, rows.Err()
}

// Post writes to the family chat.
func (s *Service) Post(ctx context.Context, userID, raw string) (ChatMessage, error) {
	body, err := social.CleanBody(raw)
	if err != nil {
		return ChatMessage{}, err
	}
	fid, _, err := membership(ctx, s.pool, userID, false)
	if err != nil {
		return ChatMessage{}, err
	}
	c := ChatMessage{Body: body, Mine: true, From: usernameOf(ctx, s.pool, userID)}
	err = s.pool.QueryRow(ctx, `INSERT INTO family_messages (family_id, sender_id, body) VALUES ($1, $2, $3) RETURNING id, created_at`,
		fid, userID, body).Scan(&c.ID, &c.CreatedAt)
	return c, err
}

// InFamily reports whether the player belongs to a family (district moves
// are refused while they do).
func (s *Service) InFamily(ctx context.Context, userID string) (bool, error) {
	_, _, err := membership(ctx, s.pool, userID, false)
	if errors.Is(err, ErrNotInFamily) {
		return false, nil
	}
	return err == nil, err
}
