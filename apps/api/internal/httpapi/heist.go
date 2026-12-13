package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"math/rand/v2"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"pengu/internal/hideout"
	"pengu/internal/social"
)

// Family heists («سرقت باندی»). A boss or underboss plans one heist at a
// time; members take the roles it needs (driver, muscle, lookout). When
// every seat is taken an officer starts it; it runs for a few hours and
// then succeeds or fails. The odds come from each crew member's own crew
// for their role. Loot is fish and goods, split evenly; never coins. The
// whole crew gets hotter (see crime.go). A family starts at most one heist
// a day.

const (
	heistCooldown = 24 * time.Hour
	heistHeatWin  = 10
	heistHeatLose = 15
)

// Heist roles.
const (
	RoleDriver  = "DRIVER"
	RoleMuscle  = "MUSCLE"
	RoleLookout = "LOOKOUT"
)

// Heist error codes.
const (
	CodeHeistBusy = "HEIST_BUSY"
	CodeNoHeist   = "NO_HEIST"
	CodeSeatTaken = "SEAT_TAKEN"
	CodeCrewShort = "CREW_SHORT"
	CodeHeistSoon = "HEIST_COOLDOWN"
)

type heistKind struct {
	Key   string           `json:"key"`
	Seats map[string]int   `json:"seats"`
	Hours int              `json:"hours"`
	Diff  int              `json:"diff"`
	Fish  int              `json:"fish"`
	Goods map[string]int64 `json:"goods"`
}

var heistKinds = []heistKind{
	{"bank_truck", map[string]int{RoleDriver: 1, RoleMuscle: 2, RoleLookout: 1}, 3, 12, 1200, map[string]int64{}},
	{"pearl_vault", map[string]int{RoleDriver: 1, RoleMuscle: 2, RoleLookout: 2}, 5, 20, 1500, map[string]int64{hideout.Pearls: 30}},
	{"arms_depot", map[string]int{RoleDriver: 2, RoleMuscle: 3, RoleLookout: 2}, 8, 32, 2500, map[string]int64{hideout.Arms: 25}},
}

func heistKindByKey(k string) (heistKind, bool) {
	for _, h := range heistKinds {
		if h.Key == k {
			return h, true
		}
	}
	return heistKind{}, false
}

// rolePower is what one member brings to a role from their own crew.
func rolePower(role string, c hideout.Crew) int {
	switch role {
	case RoleDriver:
		return 3 + c.Runners/2
	case RoleMuscle:
		return 2 + c.Muscle/2
	default:
		return 2 + c.Lookouts/2
	}
}

func heistChance(power, diff int) int { return min(90, max(15, 40+3*(power-diff))) }

type heistSeat struct {
	Username string `json:"username"`
	Role     string `json:"role"`
	Power    int    `json:"power"`
	Me       bool   `json:"me"`
	userID   string
}

type heistDTO struct {
	ID        string           `json:"id"`
	Kind      string           `json:"kind"`
	Status    string           `json:"status"`
	CreatedAt time.Time        `json:"createdAt"`
	StartedAt *time.Time       `json:"startedAt"`
	EndsAt    *time.Time       `json:"endsAt"`
	Chance    int              `json:"chance"` // live estimate while planning
	Success   *bool            `json:"success"`
	Loot      *json.RawMessage `json:"loot"`
	Crew      []heistSeat      `json:"crew"`
}

func (s *Server) myFamily(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, userID string) (familyID, role string, err error) {
	err = q.QueryRow(ctx, `SELECT family_id::text, role FROM family_members WHERE user_id = $1`, userID).Scan(&familyID, &role)
	return
}

func (s *Server) crewOf(ctx context.Context, userID string) hideout.Crew {
	if v, err := s.hideout.Get(ctx, userID); err == nil {
		return v.Crew
	}
	return hideout.Crew{}
}

// resolveHeists finishes heists past their time: rolls the outcome, pays
// the crew, warms them up and tells them. Safe to call from any request.
func (s *Server) resolveHeists(ctx context.Context) {
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	rows, err := tx.Query(ctx, `SELECT id::text, kind, chance FROM family_heists WHERE status = 'RUNNING' AND ends_at <= now()
		ORDER BY ends_at LIMIT 20 FOR UPDATE SKIP LOCKED`)
	if err != nil {
		return
	}
	type due struct {
		id, kind string
		chance   int
	}
	var list []due
	for rows.Next() {
		var d due
		if rows.Scan(&d.id, &d.kind, &d.chance) == nil {
			list = append(list, d)
		}
	}
	rows.Close()
	if len(list) == 0 {
		return
	}
	now := time.Now()
	mult := s.eventMult(ctx, EventHeistLoot)
	var scored []struct {
		uid string
		pts int
	}
	for _, d := range list {
		kind, _ := heistKindByKey(d.kind)
		crewRows, err := tx.Query(ctx, `SELECT user_id::text FROM family_heist_crew WHERE heist_id = $1`, d.id)
		if err != nil {
			return
		}
		var crew []string
		for crewRows.Next() {
			var id string
			if crewRows.Scan(&id) == nil {
				crew = append(crew, id)
			}
		}
		crewRows.Close()
		success := rand.IntN(100) < d.chance
		share := map[string]int64{}
		if success && len(crew) > 0 {
			share[hideout.Fish] = int64(kind.Fish * mult / 100 / len(crew))
			for k, v := range kind.Goods {
				share[k] = v * int64(mult) / 100 / int64(len(crew))
			}
		}
		loot, _ := json.Marshal(map[string]any{"each": share, "crew": len(crew)})
		if _, err := tx.Exec(ctx, `UPDATE family_heists SET status = 'DONE', success = $2, loot = $3 WHERE id = $1`, d.id, success, loot); err != nil {
			return
		}
		for _, uid := range crew {
			if success {
				if err := s.hideout.AddGoods(ctx, tx, uid, share); err != nil {
					return
				}
			}
			c, err := lockCrime(ctx, tx, uid, now)
			if err != nil {
				return
			}
			if success {
				c.addHeat(heistHeatWin, now)
			} else {
				c.addHeat(heistHeatLose, now)
			}
			if err := saveCrime(ctx, tx, uid, c); err != nil {
				return
			}
			pts := 3
			if success {
				pts = 10
			}
			scored = append(scored, struct {
				uid string
				pts int
			}{uid, pts})
			_ = social.Notify(ctx, tx, uid, "heist_done", map[string]any{"kind": d.kind, "success": success, "fish": share[hideout.Fish]})
		}
	}
	if tx.Commit(ctx) == nil {
		for _, x := range scored {
			s.addEventPoints(ctx, x.uid, EventHeistLoot, x.pts)
		}
	}
}

func (s *Server) loadHeist(ctx context.Context, familyID, userID string) (*heistDTO, error) {
	var h heistDTO
	err := s.store.Pool().QueryRow(ctx, `SELECT id::text, kind, status, created_at, started_at, ends_at, COALESCE(chance, 0), success, loot
		FROM family_heists WHERE family_id = $1 ORDER BY (status IN ('PLANNING', 'RUNNING')) DESC, created_at DESC LIMIT 1`, familyID).
		Scan(&h.ID, &h.Kind, &h.Status, &h.CreatedAt, &h.StartedAt, &h.EndsAt, &h.Chance, &h.Success, &h.Loot)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	rows, err := s.store.Pool().Query(ctx, `SELECT u.username::text, c.role, c.power, u.id::text FROM family_heist_crew c JOIN users u ON u.id = c.user_id
		WHERE c.heist_id = $1 ORDER BY c.joined_at`, h.ID)
	if err != nil {
		return nil, err
	}
	h.Crew = []heistSeat{}
	for rows.Next() {
		var c heistSeat
		if rows.Scan(&c.Username, &c.Role, &c.Power, &c.userID) == nil {
			c.Me = c.userID == userID
			h.Crew = append(h.Crew, c)
		}
	}
	rows.Close()
	if h.Status == "PLANNING" {
		kind, _ := heistKindByKey(h.Kind)
		p := 0
		for _, c := range h.Crew {
			p += c.Power
		}
		h.Chance = heistChance(p, kind.Diff)
	}
	return &h, nil
}

// GET /family/heist
func (s *Server) handleHeist(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	s.resolveHeists(ctx)
	fid, role, err := s.myFamily(ctx, s.store.Pool(), user.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusConflict, CodeNotInFamily, "not in a family")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	h, err := s.loadHeist(ctx, fid, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	var last *time.Time
	_ = s.store.Pool().QueryRow(ctx, `SELECT max(started_at) FROM family_heists WHERE family_id = $1`, fid).Scan(&last)
	var next *time.Time
	if last != nil && time.Since(*last) < heistCooldown {
		t := last.Add(heistCooldown)
		next = &t
	}
	crew := s.crewOf(ctx, user.ID)
	myPower := map[string]int{RoleDriver: rolePower(RoleDriver, crew), RoleMuscle: rolePower(RoleMuscle, crew), RoleLookout: rolePower(RoleLookout, crew)}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{
		"heist": h, "kinds": heistKinds, "officer": role != "MEMBER", "nextStartAt": next, "myPower": myPower,
	})
}

type heistPlanRequest struct {
	Kind string `json:"kind"`
}

// POST /family/heist: an officer plans a heist.
func (s *Server) handlePlanHeist(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	if s.familyLimited(w, user.ID) {
		return
	}
	var req heistPlanRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if _, ok := heistKindByKey(req.Kind); !ok {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "unknown heist")
		return
	}
	s.resolveHeists(ctx)
	fid, role, err := s.myFamily(ctx, s.store.Pool(), user.ID)
	if err != nil {
		writeError(w, http.StatusConflict, CodeNotInFamily, "not in a family")
		return
	}
	if role == "MEMBER" {
		writeError(w, http.StatusForbidden, CodeNotAllowed, "only the boss or an underboss plans a heist")
		return
	}
	var id string
	err = s.store.Pool().QueryRow(ctx, `INSERT INTO family_heists (family_id, kind, created_by) VALUES ($1, $2, $3) RETURNING id::text`, fid, req.Kind, user.ID).Scan(&id)
	if err != nil {
		writeError(w, http.StatusConflict, CodeHeistBusy, "your family already has a heist going")
		return
	}
	// Tell the family so they can take a seat.
	if rows, err := s.store.Pool().Query(ctx, `SELECT user_id::text FROM family_members WHERE family_id = $1 AND user_id <> $2`, fid, user.ID); err == nil {
		var ids []string
		for rows.Next() {
			var uid string
			if rows.Scan(&uid) == nil {
				ids = append(ids, uid)
			}
		}
		rows.Close()
		for _, uid := range ids {
			_ = social.Notify(ctx, s.store.Pool(), uid, "heist_planned", map[string]any{"from": user.Username, "kind": req.Kind})
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"id": id})
}

type heistSeatRequest struct {
	Role string `json:"role"`
}

// POST /family/heist/join: take a seat (or move to another role).
func (s *Server) handleJoinHeist(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	if s.familyLimited(w, user.ID) {
		return
	}
	var req heistSeatRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.Role != RoleDriver && req.Role != RoleMuscle && req.Role != RoleLookout {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "role must be DRIVER, MUSCLE or LOOKOUT")
		return
	}
	if s.jailedUntil(ctx, user.ID) != nil {
		writeError(w, http.StatusConflict, CodeJailed, "you are in jail")
		return
	}
	power := rolePower(req.Role, s.crewOf(ctx, user.ID))
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	fid, _, err := s.myFamily(ctx, tx, user.ID)
	if err != nil {
		writeError(w, http.StatusConflict, CodeNotInFamily, "not in a family")
		return
	}
	var id, kindKey string
	if err := tx.QueryRow(ctx, `SELECT id::text, kind FROM family_heists WHERE family_id = $1 AND status = 'PLANNING' FOR UPDATE`, fid).Scan(&id, &kindKey); err != nil {
		writeError(w, http.StatusConflict, CodeNoHeist, "no heist being planned")
		return
	}
	kind, _ := heistKindByKey(kindKey)
	var taken int
	_ = tx.QueryRow(ctx, `SELECT count(*) FROM family_heist_crew WHERE heist_id = $1 AND role = $2 AND user_id <> $3`, id, req.Role, user.ID).Scan(&taken)
	if taken >= kind.Seats[req.Role] {
		writeError(w, http.StatusConflict, CodeSeatTaken, "every seat of that role is taken")
		return
	}
	if _, err := tx.Exec(ctx, `INSERT INTO family_heist_crew (heist_id, user_id, role, power) VALUES ($1, $2, $3, $4)
		ON CONFLICT (heist_id, user_id) DO UPDATE SET role = EXCLUDED.role, power = EXCLUDED.power`, id, user.ID, req.Role, power); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// POST /family/heist/leave: give up your seat while planning.
func (s *Server) handleLeaveHeist(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	if s.familyLimited(w, user.ID) {
		return
	}
	tag, err := s.store.Pool().Exec(ctx, `DELETE FROM family_heist_crew c USING family_heists h
		WHERE c.heist_id = h.id AND h.status = 'PLANNING' AND c.user_id = $1`, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusConflict, CodeNoHeist, "no seat to leave")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// POST /family/heist/start: an officer starts once every seat is taken.
func (s *Server) handleStartHeist(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	if s.familyLimited(w, user.ID) {
		return
	}
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	fid, role, err := s.myFamily(ctx, tx, user.ID)
	if err != nil {
		writeError(w, http.StatusConflict, CodeNotInFamily, "not in a family")
		return
	}
	if role == "MEMBER" {
		writeError(w, http.StatusForbidden, CodeNotAllowed, "only the boss or an underboss starts a heist")
		return
	}
	var id, kindKey string
	if err := tx.QueryRow(ctx, `SELECT id::text, kind FROM family_heists WHERE family_id = $1 AND status = 'PLANNING' FOR UPDATE`, fid).Scan(&id, &kindKey); err != nil {
		writeError(w, http.StatusConflict, CodeNoHeist, "no heist being planned")
		return
	}
	var last *time.Time
	_ = tx.QueryRow(ctx, `SELECT max(started_at) FROM family_heists WHERE family_id = $1`, fid).Scan(&last)
	if last != nil && time.Since(*last) < heistCooldown {
		writeError(w, http.StatusConflict, CodeHeistSoon, "one heist a day")
		return
	}
	kind, _ := heistKindByKey(kindKey)
	rows, err := tx.Query(ctx, `SELECT user_id::text, role FROM family_heist_crew WHERE heist_id = $1`, id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	type seat struct{ uid, role string }
	var seats []seat
	count := map[string]int{}
	for rows.Next() {
		var st seat
		if rows.Scan(&st.uid, &st.role) == nil {
			seats = append(seats, st)
			count[st.role]++
		}
	}
	rows.Close()
	for r, n := range kind.Seats {
		if count[r] < n {
			writeError(w, http.StatusConflict, CodeCrewShort, "some seats are still empty")
			return
		}
	}
	// Power is taken at the start, from each member's crew right now.
	power := 0
	for _, st := range seats {
		p := rolePower(st.role, s.crewOf(ctx, st.uid))
		power += p
		if _, err := tx.Exec(ctx, `UPDATE family_heist_crew SET power = $3 WHERE heist_id = $1 AND user_id = $2`, id, st.uid, p); err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
	}
	chance := heistChance(power, kind.Diff)
	var ends time.Time
	if err := tx.QueryRow(ctx, `UPDATE family_heists SET status = 'RUNNING', started_at = now(), ends_at = now() + make_interval(hours => $2), chance = $3
		WHERE id = $1 RETURNING ends_at`, id, kind.Hours, chance).Scan(&ends); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"chance": chance, "endsAt": ends})
}

// POST /family/heist/cancel: an officer calls off a heist still being planned.
func (s *Server) handleCancelHeist(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()
	if s.familyLimited(w, user.ID) {
		return
	}
	fid, role, err := s.myFamily(ctx, s.store.Pool(), user.ID)
	if err != nil {
		writeError(w, http.StatusConflict, CodeNotInFamily, "not in a family")
		return
	}
	if role == "MEMBER" {
		writeError(w, http.StatusForbidden, CodeNotAllowed, "only the boss or an underboss calls it off")
		return
	}
	tag, err := s.store.Pool().Exec(ctx, `UPDATE family_heists SET status = 'CANCELLED' WHERE family_id = $1 AND status = 'PLANNING'`, fid)
	if err != nil || tag.RowsAffected() == 0 {
		writeError(w, http.StatusConflict, CodeNoHeist, "no heist being planned")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// heistTodo: a planned heist with an open seat, for a member not yet in it.
func (s *Server) heistTodo(ctx context.Context, userID string) []todoItem {
	s.resolveHeists(ctx) // the home screen polls this, so heists end on time
	var open bool
	_ = s.store.Pool().QueryRow(ctx, `SELECT EXISTS (
		SELECT 1 FROM family_members me JOIN family_heists h ON h.family_id = me.family_id AND h.status = 'PLANNING'
		 WHERE me.user_id = $1 AND NOT EXISTS (SELECT 1 FROM family_heist_crew c WHERE c.heist_id = h.id AND c.user_id = $1))`, userID).Scan(&open)
	if !open {
		return nil
	}
	return []todoItem{{Key: todoHeist, Href: "/family?tab=heist", rank: 33}}
}

func (s *Server) mountHeistRoutes(r chi.Router) {
	r.Group(func(r chi.Router) {
		r.Use(s.requireAuth)
		r.Get("/family/heist", s.handleHeist)
		r.Post("/family/heist", s.handlePlanHeist)
		r.Post("/family/heist/join", s.handleJoinHeist)
		r.Post("/family/heist/leave", s.handleLeaveHeist)
		r.Post("/family/heist/start", s.handleStartHeist)
		r.Post("/family/heist/cancel", s.handleCancelHeist)
	})
}
