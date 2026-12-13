package httpapi

// Game administration: the world (districts, families, heists, bounties,
// jail, season pass), a player's game profile and the game-master tools on
// it, player sanctions (ban / mute), chat moderation, the role matrix and the
// console's guided-tour progress.
//
// Every mutation runs in one transaction with its admin_audit_events row and
// needs a written reason (PROJECT_RULES: admin actions require audit). Money
// (coins) is never touched here; goods and fish live in hideouts and move
// only through the hideout service, the same way game rewards do.

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	adminsvc "pengu/internal/admin"
	"pengu/internal/hideout"
	"pengu/internal/league"
	"pengu/internal/social"
)

// Limits on game-master tools.
const (
	adminMaxGoodsPerCall  = 1_000_000 // per good, either way
	adminMaxSanctionHours = 24 * 365  // a timed sanction lasts at most a year
	moderatorMaxMuteHours = 24 * 7    // a mute without sanctions.ban lasts at most a week
)

// errAdminConflict carries a 409 message out of an adminTx body.
type errAdminConflict struct{ msg string }

func (e errAdminConflict) Error() string { return e.msg }

// errAdminBadRequest carries a 400 message out of an adminTx body.
type errAdminBadRequest struct{ msg string }

func (e errAdminBadRequest) Error() string { return e.msg }

// adminTx runs fn and its audit row in one transaction. fn returns the
// audit metadata. It answers 204 on success.
func (s *Server) adminTx(w http.ResponseWriter, r *http.Request, p sensitivePayload, action, targetType, targetID string, fn func(ctx context.Context, tx pgx.Tx) (map[string]any, error)) {
	ctx := r.Context()
	session := adminSessionFromContext(ctx)
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	meta, err := fn(ctx, tx)
	if err == nil {
		err = auditAdmin(ctx, tx, session.AdminID, action, targetType, targetID, p, requestID(r), meta)
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	var conflict errAdminConflict
	var bad errAdminBadRequest
	switch {
	case err == nil:
		w.WriteHeader(http.StatusNoContent)
	case errors.As(err, &conflict):
		writeError(w, http.StatusConflict, CodeConflict, conflict.msg)
	case errors.As(err, &bad):
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, bad.msg)
	default:
		s.writeAdminDBError(w, err)
	}
}

// adminJSONList answers {items:[...]} from a query that selects one jsonb column.
func (s *Server) adminJSONList(w http.ResponseWriter, r *http.Request, sql string, args ...any) {
	rows, err := s.store.Pool().Query(r.Context(), sql, args...)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	items, err := scanJSONRows(rows)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) adminJSONOne(ctx context.Context, sql string, args ...any) (json.RawMessage, error) {
	var raw []byte
	err := s.store.Pool().QueryRow(ctx, sql, args...).Scan(&raw)
	return raw, err
}

func (s *Server) mountAdminGameRoutes(r chi.Router) {
	r.With(s.requireAdminAuth).Get("/roles", s.handleAdminRoles)
	r.With(s.requireAdminAuth).Get("/auth/tours", s.handleAdminTours)
	r.With(s.requireAdminAuth).Post("/auth/tours", s.handleAdminTourSeen)
	r.With(s.requireAdminAuth).Delete("/auth/tours", s.handleAdminToursReset)

	view := s.requireAdminPermission("game.view", false)
	manage := s.requireAdminPermission("game.manage", true)
	r.With(view).Get("/game/overview", s.handleAdminGameOverview)
	r.With(view).Get("/game/districts", s.handleAdminDistricts)
	r.With(view).Get("/game/families", s.handleAdminFamilies)
	r.With(view).Get("/game/families/{id}", s.handleAdminFamily)
	r.With(manage).Post("/game/families/{id}/edit", s.handleAdminFamilyEdit)
	r.With(manage).Post("/game/families/{id}/kick", s.handleAdminFamilyKick)
	r.With(manage).Post("/game/families/{id}/boss", s.handleAdminFamilyBoss)
	r.With(view).Get("/game/bounties", s.handleAdminBounties)
	r.With(manage).Post("/game/bounties/{id}/cancel", s.handleAdminBountyCancel)
	r.With(view).Get("/game/heists", s.handleAdminHeists)
	r.With(manage).Post("/game/heists/{id}/cancel", s.handleAdminHeistCancel)
	r.With(view).Get("/game/jail", s.handleAdminJail)
	r.With(view).Get("/game/season", s.handleAdminSeason)

	r.With(view).Get("/users/{id}/game", s.handleAdminUserGame)
	r.With(s.requireAdminPermission("economy.goods", true)).Post("/users/{id}/goods", s.handleAdminUserGoods)
	r.With(manage).Post("/users/{id}/finish-build", s.handleAdminFinishBuild)
	r.With(manage).Post("/users/{id}/jail/release", s.handleAdminJailRelease)
	r.With(manage).Post("/users/{id}/heat/reset", s.handleAdminHeatReset)
	r.With(s.requireAdminPermission("moderation.act", true)).Post("/users/{id}/rename", s.handleAdminRename)

	r.With(s.requireAdminPermission("sanctions.view", false)).Get("/sanctions", s.handleAdminSanctions)
	r.With(s.requireAdminPermission("sanctions.view", false)).Get("/users/{id}/sanctions", s.handleAdminUserSanctions)
	// The kind decides the permission (MUTE: sanctions.mute, BAN: sanctions.ban);
	// the handler checks it after reading the body.
	r.With(s.requireAdminPermission("sanctions.view", true)).Post("/users/{id}/sanctions", s.handleAdminSanction)
	r.With(s.requireAdminPermission("sanctions.view", true)).Post("/sanctions/{id}/lift", s.handleAdminSanctionLift)

	r.With(s.requireAdminPermission("moderation.view", false)).Get("/moderation/messages", s.handleAdminMessages)
	r.With(s.requireAdminPermission("moderation.act", true)).Post("/moderation/messages/{channel}/{id}/remove", s.handleAdminMessageRemove)
}

// ---- roles and tours ----

// GET /admin/v1/roles
func (s *Server) handleAdminRoles(w http.ResponseWriter, r *http.Request) {
	matrix := adminsvc.RolePermissions()
	roles := make([]map[string]any, 0, len(adminsvc.AllRoles))
	for _, role := range adminsvc.AllRoles {
		roles = append(roles, map[string]any{"role": role, "permissions": matrix[role]})
	}
	writeJSON(w, http.StatusOK, map[string]any{"roles": roles, "permissions": adminsvc.AllPermissions})
}

// GET /admin/v1/auth/tours
func (s *Server) handleAdminTours(w http.ResponseWriter, r *http.Request) {
	session := adminSessionFromContext(r.Context())
	rows, err := s.store.Pool().Query(r.Context(), `SELECT tour FROM admin_tours WHERE admin_id = $1`, session.AdminID)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer rows.Close()
	seen := []string{}
	for rows.Next() {
		var t string
		if rows.Scan(&t) == nil {
			seen = append(seen, t)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"seen": seen})
}

// POST /admin/v1/auth/tours {tour}
func (s *Server) handleAdminTourSeen(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Tour string `json:"tour"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	req.Tour = strings.TrimSpace(req.Tour)
	if req.Tour == "" || len(req.Tour) > 60 {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "tour must be 1-60 characters")
		return
	}
	session := adminSessionFromContext(r.Context())
	if _, err := s.store.Pool().Exec(r.Context(), `INSERT INTO admin_tours (admin_id, tour) VALUES ($1, $2) ON CONFLICT DO NOTHING`, session.AdminID, req.Tour); err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// DELETE /admin/v1/auth/tours: show every tour again.
func (s *Server) handleAdminToursReset(w http.ResponseWriter, r *http.Request) {
	session := adminSessionFromContext(r.Context())
	if _, err := s.store.Pool().Exec(r.Context(), `DELETE FROM admin_tours WHERE admin_id = $1`, session.AdminID); err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---- world ----

const liveBanSQL = `ps.lifted_at IS NULL AND (ps.until IS NULL OR ps.until > now())`

// GET /admin/v1/game/overview
func (s *Server) handleAdminGameOverview(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	season := league.SeasonOf(s.gameDay(time.Now()))
	raw, err := s.adminJSONOne(ctx, `SELECT jsonb_build_object(
		'players', (SELECT count(*) FROM users),
		'activeToday', (SELECT count(DISTINCT user_id) FROM sessions WHERE created_at > now() - interval '24 hours'),
		'hideouts', (SELECT count(*) FROM hideouts),
		'families', (SELECT count(*) FROM families),
		'familyMembers', (SELECT count(*) FROM family_members),
		'jailedNow', (SELECT count(*) FROM player_crime WHERE jail_until > now()),
		'openBounties', (SELECT count(*) FROM bounties WHERE status = 'OPEN'),
		'openBountyFish', (SELECT COALESCE(sum(fish), 0) FROM bounties WHERE status = 'OPEN'),
		'activeHeists', (SELECT count(*) FROM family_heists WHERE status IN ('PLANNING', 'RUNNING')),
		'runningBuilds', (SELECT count(*) FROM build_queue WHERE status = 'BUILDING'),
		'liveEvents', (SELECT count(*) FROM game_events WHERE cancelled_at IS NULL AND starts_at <= now() AND ends_at > now()),
		'bannedNow', (SELECT count(DISTINCT user_id) FROM player_sanctions ps WHERE kind = 'BAN' AND `+liveBanSQL+`),
		'mutedNow', (SELECT count(DISTINCT user_id) FROM player_sanctions ps WHERE kind = 'MUTE' AND `+liveBanSQL+`),
		'messagesToday', (SELECT count(*) FROM messages WHERE created_at > now() - interval '24 hours')
		                + (SELECT count(*) FROM family_messages WHERE created_at > now() - interval '24 hours'),
		'vipActive', (SELECT count(*) FROM player_vip WHERE until > now()),
		'season', $1::int,
		'passPremium', (SELECT count(*) FROM season_pass WHERE season = $1 AND premium),
		'fishInHideouts', (SELECT COALESCE(sum(fish_milli), 0) / 1000 FROM hideouts))`, season)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, json.RawMessage(raw))
}

// GET /admin/v1/game/districts
func (s *Server) handleAdminDistricts(w http.ResponseWriter, r *http.Request) {
	s.adminJSONList(w, r, `SELECT jsonb_build_object('id', d.id, 'name', d.name, 'racket', d.racket, 'worksLevel', d.works_level,
		'hideouts', (SELECT count(*) FROM hideouts h WHERE h.district_id = d.id),
		'homes', (SELECT count(*) FROM hideouts h WHERE h.district_id = d.id AND h.is_home),
		'families', (SELECT count(*) FROM families f WHERE f.district_id = d.id),
		'chatToday', (SELECT count(*) FROM messages m WHERE m.district_id = d.id AND m.created_at > now() - interval '24 hours'))
		FROM districts d ORDER BY d.id`)
}

// GET /admin/v1/game/families?q=
func (s *Server) handleAdminFamilies(w http.ResponseWriter, r *http.Request) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	s.adminJSONList(w, r, `SELECT jsonb_build_object('id', f.id, 'name', f.name, 'tag', f.tag, 'districtId', f.district_id, 'district', d.name,
		'open', f.open, 'motto', f.motto, 'createdAt', f.created_at,
		'members', (SELECT count(*) FROM family_members m WHERE m.family_id = f.id),
		'boss', (SELECT u.username FROM family_members m JOIN users u ON u.id = m.user_id WHERE m.family_id = f.id AND m.role = 'BOSS'),
		'heist', (SELECT status FROM family_heists h WHERE h.family_id = f.id AND h.status IN ('PLANNING', 'RUNNING')))
		FROM families f JOIN districts d ON d.id = f.district_id
		WHERE $1 = '' OR f.name::text ILIKE '%'||$1||'%' OR f.tag::text ILIKE '%'||$1||'%'
		ORDER BY (SELECT count(*) FROM family_members m WHERE m.family_id = f.id) DESC, f.created_at LIMIT 200`, q)
}

// GET /admin/v1/game/families/{id}
func (s *Server) handleAdminFamily(w http.ResponseWriter, r *http.Request) {
	raw, err := s.adminJSONOne(r.Context(), `SELECT jsonb_build_object('id', f.id, 'name', f.name, 'tag', f.tag, 'districtId', f.district_id, 'district', d.name,
		'open', f.open, 'motto', f.motto, 'createdAt', f.created_at,
		'members', COALESCE((SELECT jsonb_agg(jsonb_build_object('userId', u.id, 'username', u.username, 'role', m.role, 'joinedAt', m.joined_at,
			'level', COALESCE(ps.level, 1)) ORDER BY CASE m.role WHEN 'BOSS' THEN 0 WHEN 'UNDERBOSS' THEN 1 ELSE 2 END, m.joined_at)
			FROM family_members m JOIN users u ON u.id = m.user_id LEFT JOIN player_stats ps ON ps.user_id = u.id WHERE m.family_id = f.id), '[]'::jsonb),
		'requests', (SELECT count(*) FROM family_requests fr WHERE fr.family_id = f.id),
		'heists', COALESCE((SELECT jsonb_agg(x ORDER BY x->>'createdAt' DESC) FROM (SELECT jsonb_build_object('id', h.id, 'kind', h.kind, 'status', h.status,
			'createdAt', h.created_at, 'endsAt', h.ends_at, 'chance', h.chance, 'success', h.success, 'loot', h.loot,
			'crew', (SELECT count(*) FROM family_heist_crew c WHERE c.heist_id = h.id)) x
			FROM family_heists h WHERE h.family_id = f.id ORDER BY h.created_at DESC LIMIT 10) t), '[]'::jsonb),
		'chat', COALESCE((SELECT jsonb_agg(x ORDER BY (x->>'id')::bigint DESC) FROM (SELECT jsonb_build_object('id', fm.id, 'sender', u.username, 'senderId', fm.sender_id,
			'body', fm.body, 'createdAt', fm.created_at) x
			FROM family_messages fm LEFT JOIN users u ON u.id = fm.sender_id WHERE fm.family_id = f.id ORDER BY fm.id DESC LIMIT 50) t), '[]'::jsonb))
		FROM families f JOIN districts d ON d.id = f.district_id WHERE f.id::text = $1`, chi.URLParam(r, "id"))
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, json.RawMessage(raw))
}

// POST /admin/v1/game/families/{id}/edit {name?, tag?, motto?, open?, reason}
func (s *Server) handleAdminFamilyEdit(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name      *string `json:"name"`
		Tag       *string `json:"tag"`
		Motto     *string `json:"motto"`
		Open      *bool   `json:"open"`
		Reason    string  `json:"reason"`
		Reference string  `json:"reference"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	p := sensitivePayload{req.Reason, req.Reference}
	if !requireReason(w, p) {
		return
	}
	id := chi.URLParam(r, "id")
	s.adminTx(w, r, p, "ADMIN_FAMILY_EDIT", "family", id, func(ctx context.Context, tx pgx.Tx) (map[string]any, error) {
		var name, tag, motto string
		var open bool
		if err := tx.QueryRow(ctx, `SELECT name::text, tag::text, motto, open FROM families WHERE id::text = $1 FOR UPDATE`, id).Scan(&name, &tag, &motto, &open); err != nil {
			return nil, err
		}
		before := map[string]any{"name": name, "tag": tag, "motto": motto, "open": open}
		if req.Name != nil {
			name = strings.TrimSpace(*req.Name)
		}
		if req.Tag != nil {
			tag = strings.ToUpper(strings.TrimSpace(*req.Tag))
		}
		if req.Motto != nil {
			motto = strings.TrimSpace(*req.Motto)
		}
		if req.Open != nil {
			open = *req.Open
		}
		if n := len([]rune(name)); n < 3 || n > 24 {
			return nil, errAdminBadRequest{"name must be 3-24 characters"}
		}
		if n := len([]rune(tag)); n < 2 || n > 4 {
			return nil, errAdminBadRequest{"tag must be 2-4 characters"}
		}
		if len([]rune(motto)) > 120 {
			return nil, errAdminBadRequest{"motto must be at most 120 characters"}
		}
		var taken bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM families WHERE id::text <> $1 AND (name = $2::citext OR tag = $3::citext))`, id, name, tag).Scan(&taken); err != nil {
			return nil, err
		}
		if taken {
			return nil, errAdminConflict{"another family already uses that name or tag"}
		}
		if _, err := tx.Exec(ctx, `UPDATE families SET name = $2, tag = $3, motto = $4, open = $5 WHERE id::text = $1`, id, name, tag, motto, open); err != nil {
			return nil, err
		}
		return map[string]any{"before": before, "after": map[string]any{"name": name, "tag": tag, "motto": motto, "open": open}}, nil
	})
}

type adminUserTarget struct {
	UserID    string `json:"userId"`
	Reason    string `json:"reason"`
	Reference string `json:"reference"`
}

// POST /admin/v1/game/families/{id}/kick {userId, reason}
func (s *Server) handleAdminFamilyKick(w http.ResponseWriter, r *http.Request) {
	var req adminUserTarget
	if !decodeJSON(w, r, &req) {
		return
	}
	p := sensitivePayload{req.Reason, req.Reference}
	if !requireReason(w, p) {
		return
	}
	id := chi.URLParam(r, "id")
	s.adminTx(w, r, p, "ADMIN_FAMILY_KICK", "family", id, func(ctx context.Context, tx pgx.Tx) (map[string]any, error) {
		var role, username string
		err := tx.QueryRow(ctx, `SELECT m.role, u.username::text FROM family_members m JOIN users u ON u.id = m.user_id
			WHERE m.family_id::text = $1 AND m.user_id::text = $2 FOR UPDATE OF m`, id, req.UserID).Scan(&role, &username)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, errAdminConflict{"that player is not in this family"}
		}
		if err != nil {
			return nil, err
		}
		if role == "BOSS" {
			return nil, errAdminConflict{"make another member the boss first"}
		}
		if _, err := tx.Exec(ctx, `DELETE FROM family_members WHERE user_id::text = $1`, req.UserID); err != nil {
			return nil, err
		}
		_, _ = tx.Exec(ctx, `DELETE FROM family_heist_crew c USING family_heists h WHERE c.heist_id = h.id AND h.family_id::text = $1 AND h.status = 'PLANNING' AND c.user_id::text = $2`, id, req.UserID)
		_ = social.Notify(ctx, tx, req.UserID, "family_kicked_admin", map[string]any{})
		return map[string]any{"userId": req.UserID, "username": username, "role": role}, nil
	})
}

// POST /admin/v1/game/families/{id}/boss {userId, reason}: the old boss becomes underboss.
func (s *Server) handleAdminFamilyBoss(w http.ResponseWriter, r *http.Request) {
	var req adminUserTarget
	if !decodeJSON(w, r, &req) {
		return
	}
	p := sensitivePayload{req.Reason, req.Reference}
	if !requireReason(w, p) {
		return
	}
	id := chi.URLParam(r, "id")
	s.adminTx(w, r, p, "ADMIN_FAMILY_BOSS", "family", id, func(ctx context.Context, tx pgx.Tx) (map[string]any, error) {
		var role string
		err := tx.QueryRow(ctx, `SELECT role FROM family_members WHERE family_id::text = $1 AND user_id::text = $2 FOR UPDATE`, id, req.UserID).Scan(&role)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, errAdminConflict{"that player is not in this family"}
		}
		if err != nil {
			return nil, err
		}
		if role == "BOSS" {
			return nil, errAdminConflict{"that player is already the boss"}
		}
		var oldBoss *string
		_ = tx.QueryRow(ctx, `UPDATE family_members SET role = 'UNDERBOSS' WHERE family_id::text = $1 AND role = 'BOSS' RETURNING user_id::text`, id).Scan(&oldBoss)
		if _, err := tx.Exec(ctx, `UPDATE family_members SET role = 'BOSS' WHERE family_id::text = $1 AND user_id::text = $2`, id, req.UserID); err != nil {
			return nil, err
		}
		return map[string]any{"newBoss": req.UserID, "oldBoss": oldBoss}, nil
	})
}

// GET /admin/v1/game/bounties?status=OPEN|CLAIMED|EXPIRED|ALL
func (s *Server) handleAdminBounties(w http.ResponseWriter, r *http.Request) {
	status := strings.ToUpper(strings.TrimSpace(r.URL.Query().Get("status")))
	if status == "" {
		status = "OPEN"
	}
	if status == "ALL" {
		status = ""
	}
	s.adminJSONList(w, r, `SELECT jsonb_build_object('id', b.id, 'placerId', b.placer_id, 'placer', pu.username, 'targetId', b.target_id, 'target', tu.username,
		'fish', b.fish, 'status', b.status, 'hunter', hu.username, 'paidFish', b.paid_fish, 'createdAt', b.created_at, 'expiresAt', b.expires_at, 'closedAt', b.closed_at)
		FROM bounties b JOIN users pu ON pu.id = b.placer_id JOIN users tu ON tu.id = b.target_id LEFT JOIN users hu ON hu.id = b.hunter_id
		WHERE $1 = '' OR b.status = $1 ORDER BY b.created_at DESC LIMIT 200`, status)
}

// POST /admin/v1/game/bounties/{id}/cancel {reason}: closes an open bounty and gives the placer their fish back.
func (s *Server) handleAdminBountyCancel(w http.ResponseWriter, r *http.Request) {
	var p sensitivePayload
	if !decodeJSON(w, r, &p) || !requireReason(w, p) {
		return
	}
	id := chi.URLParam(r, "id")
	s.adminTx(w, r, p, "ADMIN_BOUNTY_CANCEL", "bounty", id, func(ctx context.Context, tx pgx.Tx) (map[string]any, error) {
		var placer, target string
		var fish int
		err := tx.QueryRow(ctx, `UPDATE bounties b SET status = 'EXPIRED', closed_at = now() FROM users u
			WHERE b.id::text = $1 AND b.status = 'OPEN' AND u.id = b.target_id
			RETURNING b.placer_id::text, b.fish, u.username::text`, id).Scan(&placer, &fish, &target)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, errAdminConflict{"this bounty is not open"}
		}
		if err != nil {
			return nil, err
		}
		if err := s.hideout.AddGoods(ctx, tx, placer, map[string]int64{hideout.Fish: int64(fish)}); err != nil {
			return nil, err
		}
		_ = social.Notify(ctx, tx, placer, "bounty_expired", map[string]any{"target": target, "fish": fish})
		return map[string]any{"placerId": placer, "refundedFish": fish}, nil
	})
}

// GET /admin/v1/game/heists?status=active|all
func (s *Server) handleAdminHeists(w http.ResponseWriter, r *http.Request) {
	all := r.URL.Query().Get("status") == "all"
	s.adminJSONList(w, r, `SELECT jsonb_build_object('id', h.id, 'familyId', f.id, 'family', f.name, 'tag', f.tag, 'kind', h.kind, 'status', h.status,
		'createdAt', h.created_at, 'startedAt', h.started_at, 'endsAt', h.ends_at, 'chance', h.chance, 'success', h.success, 'loot', h.loot,
		'crew', COALESCE((SELECT jsonb_agg(jsonb_build_object('username', u.username, 'role', c.role, 'power', c.power))
			FROM family_heist_crew c JOIN users u ON u.id = c.user_id WHERE c.heist_id = h.id), '[]'::jsonb))
		FROM family_heists h JOIN families f ON f.id = h.family_id
		WHERE $1 OR h.status IN ('PLANNING', 'RUNNING') ORDER BY h.created_at DESC LIMIT 200`, all)
}

// POST /admin/v1/game/heists/{id}/cancel {reason}: calls off a planned or running heist. Nobody gets loot.
func (s *Server) handleAdminHeistCancel(w http.ResponseWriter, r *http.Request) {
	var p sensitivePayload
	if !decodeJSON(w, r, &p) || !requireReason(w, p) {
		return
	}
	id := chi.URLParam(r, "id")
	s.adminTx(w, r, p, "ADMIN_HEIST_CANCEL", "heist", id, func(ctx context.Context, tx pgx.Tx) (map[string]any, error) {
		var old string
		err := tx.QueryRow(ctx, `SELECT status FROM family_heists WHERE id::text = $1 FOR UPDATE`, id).Scan(&old)
		if err != nil {
			return nil, err
		}
		if old != "PLANNING" && old != "RUNNING" {
			return nil, errAdminConflict{"this heist is already over"}
		}
		if _, err := tx.Exec(ctx, `UPDATE family_heists SET status = 'CANCELLED' WHERE id::text = $1`, id); err != nil {
			return nil, err
		}
		return map[string]any{"from": old}, nil
	})
}

// GET /admin/v1/game/jail
func (s *Server) handleAdminJail(w http.ResponseWriter, r *http.Request) {
	s.adminJSONList(w, r, `SELECT jsonb_build_object('userId', u.id, 'username', u.username, 'jailUntil', c.jail_until, 'jailCount', c.jail_count, 'heat', c.heat)
		FROM player_crime c JOIN users u ON u.id = c.user_id WHERE c.jail_until > now() ORDER BY c.jail_until LIMIT 500`)
}

// GET /admin/v1/game/season
func (s *Server) handleAdminSeason(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	season := league.SeasonOf(s.gameDay(time.Now()))
	first, last := league.SeasonBounds(season)
	raw, err := s.adminJSONOne(ctx, `SELECT jsonb_build_object('season', $1::int, 'startsOn', $2::text, 'endsOn', $3::text,
		'players', (SELECT count(DISTINCT user_id) FROM season_pass_points WHERE season = $1),
		'premium', (SELECT count(*) FROM season_pass WHERE season = $1 AND premium),
		'pointsToday', (SELECT COALESCE(sum(points), 0) FROM season_pass_points WHERE season = $1 AND day = CURRENT_DATE),
		'top', COALESCE((SELECT jsonb_agg(x) FROM (SELECT jsonb_build_object('username', u.username, 'userId', u.id, 'points', sum(p.points),
			'premium', COALESCE(bool_or(sp.premium), false)) x
			FROM season_pass_points p JOIN users u ON u.id = p.user_id LEFT JOIN season_pass sp ON sp.user_id = p.user_id AND sp.season = p.season
			WHERE p.season = $1 GROUP BY u.id, u.username ORDER BY sum(p.points) DESC LIMIT 20) t), '[]'::jsonb))`,
		season, first.Format("2006-01-02"), last.Format("2006-01-02"))
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, json.RawMessage(raw))
}

// ---- one player ----

// GET /admin/v1/users/{id}/game
func (s *Server) handleAdminUserGame(w http.ResponseWriter, r *http.Request) {
	raw, err := s.adminJSONOne(r.Context(), `SELECT jsonb_build_object('userId', u.id, 'username', u.username,
		'hideouts', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name, 'district', d.name, 'districtId', d.id, 'isHome', h.is_home,
			'stockAt', h.resources_at,
			'stock', jsonb_build_object('fish', h.fish_milli / 1000, 'ice', h.ice_milli / 1000, 'pearls', h.pearls_milli / 1000,
				'contraband', h.contraband_milli / 1000, 'arms', h.arms_milli / 1000),
			'buildings', COALESCE((SELECT jsonb_agg(jsonb_build_object('slot', b.slot, 'building', b.building, 'level', b.level) ORDER BY b.slot)
				FROM hideout_buildings b WHERE b.hideout_id = h.id), '[]'::jsonb),
			'build', (SELECT jsonb_build_object('id', q.id, 'building', q.building, 'targetLevel', q.target_level, 'startedAt', q.started_at, 'finishesAt', q.finishes_at)
				FROM build_queue q WHERE q.hideout_id = h.id AND q.status = 'BUILDING'))
			ORDER BY h.is_home DESC, h.created_at)
			FROM hideouts h JOIN districts d ON d.id = h.district_id WHERE h.user_id = u.id), '[]'::jsonb),
		'crime', (SELECT jsonb_build_object('energy', c.energy, 'heat', c.heat, 'jailUntil', c.jail_until, 'jailCount', c.jail_count)
			FROM player_crime c WHERE c.user_id = u.id),
		'family', (SELECT jsonb_build_object('id', f.id, 'name', f.name, 'tag', f.tag, 'role', m.role)
			FROM family_members m JOIN families f ON f.id = m.family_id WHERE m.user_id = u.id),
		'bountyOnThem', (SELECT COALESCE(sum(fish), 0) FROM bounties WHERE target_id = u.id AND status = 'OPEN'),
		'bountiesPlaced', (SELECT count(*) FROM bounties WHERE placer_id = u.id AND status = 'OPEN'),
		'vipUntil', (SELECT until FROM player_vip WHERE user_id = u.id),
		'streak', (SELECT jsonb_build_object('current', current, 'best', best) FROM player_streaks WHERE user_id = u.id),
		'achievements', (SELECT count(*) FROM player_achievements WHERE user_id = u.id),
		'friends', (SELECT count(*) FROM friends WHERE user_id = u.id),
		'muted', EXISTS (SELECT 1 FROM player_sanctions ps WHERE ps.user_id = u.id AND ps.kind = 'MUTE' AND `+liveBanSQL+`),
		'banned', EXISTS (SELECT 1 FROM player_sanctions ps WHERE ps.user_id = u.id AND ps.kind = 'BAN' AND `+liveBanSQL+`))
		FROM users u WHERE u.id::text = $1`, chi.URLParam(r, "id"))
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, json.RawMessage(raw))
}

// POST /admin/v1/users/{id}/goods {goods:{fish:100, ice:-5}, reason}
// Adds (positive) or takes (negative) goods from the hideout the player is
// using, the same way game rewards and fees do. Never coins.
func (s *Server) handleAdminUserGoods(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Goods     map[string]int64 `json:"goods"`
		Reason    string           `json:"reason"`
		Reference string           `json:"reference"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	p := sensitivePayload{req.Reason, req.Reference}
	if !requireReason(w, p) {
		return
	}
	add, take := map[string]int64{}, map[string]int64{}
	for k, v := range req.Goods {
		valid := false
		for _, g := range hideout.AllResources {
			valid = valid || g == k
		}
		if !valid || v == 0 || v > adminMaxGoodsPerCall || v < -adminMaxGoodsPerCall {
			writeError(w, http.StatusBadRequest, CodeInvalidRequest, "goods must be fish/ice/pearls/contraband/arms, non-zero, at most 1,000,000 each")
			return
		}
		if v > 0 {
			add[k] = v
		} else {
			take[k] = -v
		}
	}
	if len(add)+len(take) == 0 {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "nothing to change")
		return
	}
	id := chi.URLParam(r, "id")
	s.adminTx(w, r, p, "ADMIN_GOODS_ADJUST", "user", id, func(ctx context.Context, tx pgx.Tx) (map[string]any, error) {
		var exists bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM hideouts WHERE user_id::text = $1)`, id).Scan(&exists); err != nil {
			return nil, err
		}
		if !exists {
			return nil, errAdminConflict{"this player has no hideout yet"}
		}
		if len(take) > 0 {
			if err := s.hideout.TakeGoods(ctx, tx, id, take); err != nil {
				if errors.Is(err, hideout.ErrInsufficientStock) {
					return nil, errAdminConflict{"the player does not have that much to take"}
				}
				return nil, err
			}
		}
		if len(add) > 0 {
			if err := s.hideout.AddGoods(ctx, tx, id, add); err != nil {
				return nil, err
			}
			_ = social.Notify(ctx, tx, id, "admin_gift", map[string]any{"goods": add})
		}
		return map[string]any{"goods": req.Goods}, nil
	})
}

// POST /admin/v1/users/{id}/finish-build {reason}: ends the running build now.
func (s *Server) handleAdminFinishBuild(w http.ResponseWriter, r *http.Request) {
	var p sensitivePayload
	if !decodeJSON(w, r, &p) || !requireReason(w, p) {
		return
	}
	id := chi.URLParam(r, "id")
	s.adminTx(w, r, p, "ADMIN_FINISH_BUILD", "user", id, func(ctx context.Context, tx pgx.Tx) (map[string]any, error) {
		rows, err := tx.Query(ctx, `SELECT q.id::text, q.building, q.target_level FROM build_queue q JOIN hideouts h ON h.id = q.hideout_id
			WHERE h.user_id::text = $1 AND q.status = 'BUILDING' FOR UPDATE OF q`, id)
		if err != nil {
			return nil, err
		}
		type b struct {
			id, building string
			level        int
		}
		var builds []b
		for rows.Next() {
			var x b
			if rows.Scan(&x.id, &x.building, &x.level) == nil {
				builds = append(builds, x)
			}
		}
		rows.Close()
		if len(builds) == 0 {
			return nil, errAdminConflict{"nothing is being built"}
		}
		done := []map[string]any{}
		for _, x := range builds {
			if _, err := s.hideout.SpeedUp(ctx, tx, x.id, 10*365*24*time.Hour); err != nil {
				return nil, err
			}
			done = append(done, map[string]any{"queueId": x.id, "building": x.building, "level": x.level})
		}
		return map[string]any{"builds": done}, nil
	})
}

// POST /admin/v1/users/{id}/jail/release {reason}
func (s *Server) handleAdminJailRelease(w http.ResponseWriter, r *http.Request) {
	var p sensitivePayload
	if !decodeJSON(w, r, &p) || !requireReason(w, p) {
		return
	}
	id := chi.URLParam(r, "id")
	s.adminTx(w, r, p, "ADMIN_JAIL_RELEASE", "user", id, func(ctx context.Context, tx pgx.Tx) (map[string]any, error) {
		var until *time.Time
		err := tx.QueryRow(ctx, `UPDATE player_crime n SET jail_until = NULL FROM player_crime o
			WHERE n.user_id = o.user_id AND n.user_id::text = $1 AND o.jail_until > now() RETURNING o.jail_until`, id).Scan(&until)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, errAdminConflict{"this player is not in jail"}
		}
		if err != nil {
			return nil, err
		}
		return map[string]any{"wasUntil": until}, nil
	})
}

// POST /admin/v1/users/{id}/heat/reset {reason}
func (s *Server) handleAdminHeatReset(w http.ResponseWriter, r *http.Request) {
	var p sensitivePayload
	if !decodeJSON(w, r, &p) || !requireReason(w, p) {
		return
	}
	id := chi.URLParam(r, "id")
	s.adminTx(w, r, p, "ADMIN_HEAT_RESET", "user", id, func(ctx context.Context, tx pgx.Tx) (map[string]any, error) {
		var heat int
		err := tx.QueryRow(ctx, `UPDATE player_crime n SET heat = 0, heat_at = now() FROM player_crime o
			WHERE n.user_id = o.user_id AND n.user_id::text = $1 RETURNING o.heat`, id).Scan(&heat)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, errAdminConflict{"this player has never done a job"}
		}
		if err != nil {
			return nil, err
		}
		return map[string]any{"heatWas": heat}, nil
	})
}

// POST /admin/v1/users/{id}/rename {username, reason}: replaces a rude or impersonating name.
func (s *Server) handleAdminRename(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Username  string `json:"username"`
		Reason    string `json:"reason"`
		Reference string `json:"reference"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	p := sensitivePayload{req.Reason, req.Reference}
	if !requireReason(w, p) {
		return
	}
	name := strings.TrimSpace(req.Username)
	if n := len(name); n < 3 || n > 24 {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "username must be 3-24 characters")
		return
	}
	id := chi.URLParam(r, "id")
	s.adminTx(w, r, p, "ADMIN_RENAME_PLAYER", "user", id, func(ctx context.Context, tx pgx.Tx) (map[string]any, error) {
		var old string
		if err := tx.QueryRow(ctx, `SELECT username::text FROM users WHERE id::text = $1 FOR UPDATE`, id).Scan(&old); err != nil {
			return nil, err
		}
		var taken bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE username = $1::citext AND id::text <> $2)`, name, id).Scan(&taken); err != nil {
			return nil, err
		}
		if taken {
			return nil, errAdminConflict{"that name is taken"}
		}
		if _, err := tx.Exec(ctx, `UPDATE users SET username = $2 WHERE id::text = $1`, id, name); err != nil {
			return nil, err
		}
		_ = social.Notify(ctx, tx, id, "renamed_by_admin", map[string]any{"username": name})
		return map[string]any{"from": old, "to": name}, nil
	})
}

// ---- sanctions ----

const sanctionJSON = `jsonb_build_object('id', ps.id, 'userId', ps.user_id, 'username', u.username, 'kind', ps.kind, 'reason', ps.reason,
	'publicNote', ps.public_note, 'adminName', COALESCE(a.display_name, 'System'), 'createdAt', ps.created_at, 'until', ps.until,
	'liftedAt', ps.lifted_at, 'liftedBy', la.display_name, 'liftReason', ps.lift_reason,
	'active', ps.lifted_at IS NULL AND (ps.until IS NULL OR ps.until > now()))`

const sanctionFrom = ` FROM player_sanctions ps JOIN users u ON u.id = ps.user_id
	LEFT JOIN admin_accounts a ON a.id = ps.admin_id LEFT JOIN admin_accounts la ON la.id = ps.lifted_by `

// GET /admin/v1/sanctions?active=1
func (s *Server) handleAdminSanctions(w http.ResponseWriter, r *http.Request) {
	active := r.URL.Query().Get("active") == "1"
	s.adminJSONList(w, r, `SELECT `+sanctionJSON+sanctionFrom+`
		WHERE NOT $1 OR (`+liveBanSQL+`) ORDER BY ps.created_at DESC LIMIT 300`, active)
}

// GET /admin/v1/users/{id}/sanctions
func (s *Server) handleAdminUserSanctions(w http.ResponseWriter, r *http.Request) {
	s.adminJSONList(w, r, `SELECT `+sanctionJSON+sanctionFrom+` WHERE ps.user_id::text = $1 ORDER BY ps.created_at DESC`, chi.URLParam(r, "id"))
}

func (s *Server) sanctionPermission(r *http.Request, kind string) bool {
	session := adminSessionFromContext(r.Context())
	switch kind {
	case "BAN":
		return s.admin.HasPermission(session.Role, "sanctions.ban")
	case "MUTE":
		return s.admin.HasPermission(session.Role, "sanctions.mute")
	}
	return false
}

// POST /admin/v1/users/{id}/sanctions {kind, hours, publicNote, reason}
// hours = 0 means permanent. A ban also signs the player out everywhere.
func (s *Server) handleAdminSanction(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Kind       string `json:"kind"`
		Hours      int    `json:"hours"`
		PublicNote string `json:"publicNote"`
		Reason     string `json:"reason"`
		Reference  string `json:"reference"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	p := sensitivePayload{req.Reason, req.Reference}
	if !requireReason(w, p) {
		return
	}
	req.Kind = strings.ToUpper(strings.TrimSpace(req.Kind))
	if req.Kind != "BAN" && req.Kind != "MUTE" {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "kind must be BAN or MUTE")
		return
	}
	if !s.sanctionPermission(r, req.Kind) {
		writeError(w, http.StatusForbidden, CodeForbidden, "admin permission denied")
		return
	}
	if req.Hours < 0 || req.Hours > adminMaxSanctionHours {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "hours must be 0 (permanent) to 8760")
		return
	}
	session := adminSessionFromContext(r.Context())
	canBan := s.admin.HasPermission(session.Role, "sanctions.ban")
	if req.Kind == "MUTE" && !canBan && (req.Hours == 0 || req.Hours > moderatorMaxMuteHours) {
		writeError(w, http.StatusForbidden, CodeForbidden, "a mute longer than a week needs sanctions.ban")
		return
	}
	note := strings.TrimSpace(req.PublicNote)
	if len([]rune(note)) > 300 {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "public note must be at most 300 characters")
		return
	}
	id := chi.URLParam(r, "id")
	var until *time.Time
	if req.Hours > 0 {
		t := time.Now().Add(time.Duration(req.Hours) * time.Hour)
		until = &t
	}
	action := "ADMIN_MUTE_PLAYER"
	if req.Kind == "BAN" {
		action = "ADMIN_BAN_PLAYER"
	}
	ctx := r.Context()
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	var exists bool
	if err = tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE id::text = $1)`, id).Scan(&exists); err != nil || !exists {
		if err == nil {
			err = pgx.ErrNoRows
		}
		s.writeAdminDBError(w, err)
		return
	}
	var sid string
	err = tx.QueryRow(ctx, `INSERT INTO player_sanctions (user_id, kind, reason, public_note, admin_id, until)
		VALUES ($1::uuid, $2, $3, $4, $5, $6) RETURNING id::text`, id, req.Kind, strings.TrimSpace(req.Reason), note, session.AdminID, until).Scan(&sid)
	if err == nil && req.Kind == "BAN" {
		_, err = tx.Exec(ctx, `DELETE FROM sessions WHERE user_id::text = $1`, id)
	}
	if err == nil && req.Kind == "MUTE" {
		err = social.Notify(ctx, tx, id, "muted", map[string]any{"until": until, "note": note})
	}
	if err == nil {
		err = auditAdmin(ctx, tx, session.AdminID, action, "user", id, p, requestID(r), map[string]any{"sanctionId": sid, "hours": req.Hours, "until": until, "publicNote": note})
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"id": sid, "until": until})
}

// POST /admin/v1/sanctions/{id}/lift {reason}
func (s *Server) handleAdminSanctionLift(w http.ResponseWriter, r *http.Request) {
	var p sensitivePayload
	if !decodeJSON(w, r, &p) || !requireReason(w, p) {
		return
	}
	id := chi.URLParam(r, "id")
	var kind, userID string
	if err := s.store.Pool().QueryRow(r.Context(), `SELECT kind, user_id::text FROM player_sanctions WHERE id::text = $1`, id).Scan(&kind, &userID); err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	if !s.sanctionPermission(r, kind) {
		writeError(w, http.StatusForbidden, CodeForbidden, "admin permission denied")
		return
	}
	session := adminSessionFromContext(r.Context())
	action := "ADMIN_UNMUTE_PLAYER"
	if kind == "BAN" {
		action = "ADMIN_UNBAN_PLAYER"
	}
	s.adminTx(w, r, p, action, "user", userID, func(ctx context.Context, tx pgx.Tx) (map[string]any, error) {
		tag, err := tx.Exec(ctx, `UPDATE player_sanctions ps SET lifted_at = now(), lifted_by = $2, lift_reason = $3
			WHERE ps.id::text = $1 AND `+liveBanSQL, id, session.AdminID, strings.TrimSpace(p.Reason))
		if err != nil {
			return nil, err
		}
		if tag.RowsAffected() == 0 {
			return nil, errAdminConflict{"this sanction is no longer in force"}
		}
		return map[string]any{"sanctionId": id, "kind": kind}, nil
	})
}

// mutedOut answers 403 MUTED when the player may not send messages now.
func (s *Server) mutedOut(w http.ResponseWriter, ctx context.Context, userID string) bool {
	var until *time.Time
	var muted bool
	err := s.store.Pool().QueryRow(ctx, `SELECT true, max(COALESCE(until, 'infinity'::timestamptz)) FROM player_sanctions ps
		WHERE ps.user_id = $1 AND ps.kind = 'MUTE' AND `+liveBanSQL+` HAVING count(*) > 0`, userID).Scan(&muted, &until)
	if err != nil || !muted {
		return false
	}
	writeError(w, http.StatusForbidden, CodeMuted, "you cannot send messages right now")
	return true
}

// ---- chat moderation ----

// GET /admin/v1/moderation/messages?channel=all|dm|district|family&q=&user=&limit=
func (s *Server) handleAdminMessages(w http.ResponseWriter, r *http.Request) {
	channel := strings.TrimSpace(r.URL.Query().Get("channel"))
	if channel == "" {
		channel = "all"
	}
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	user := strings.TrimSpace(r.URL.Query().Get("user"))
	limit := queryInt(r, "limit", 100, 1, 300)
	s.adminJSONList(w, r, `SELECT x FROM (
		SELECT jsonb_build_object('channel', CASE WHEN m.recipient_id IS NULL THEN 'district' ELSE 'dm' END, 'id', m.id,
			'senderId', m.sender_id, 'sender', su.username, 'to', COALESCE(ru.username::text, d.name), 'body', m.body, 'createdAt', m.created_at) x, m.created_at t
		FROM messages m JOIN users su ON su.id = m.sender_id LEFT JOIN users ru ON ru.id = m.recipient_id LEFT JOIN districts d ON d.id = m.district_id
		WHERE ($1 = 'all' OR ($1 = 'dm' AND m.recipient_id IS NOT NULL) OR ($1 = 'district' AND m.district_id IS NOT NULL))
		  AND ($2 = '' OR m.body ILIKE '%'||$2||'%') AND ($3 = '' OR su.username = $3::citext OR ru.username = $3::citext)
		UNION ALL
		SELECT jsonb_build_object('channel', 'family', 'id', fm.id, 'senderId', fm.sender_id, 'sender', su.username, 'to', f.name,
			'body', fm.body, 'createdAt', fm.created_at) x, fm.created_at t
		FROM family_messages fm JOIN families f ON f.id = fm.family_id LEFT JOIN users su ON su.id = fm.sender_id
		WHERE ($1 IN ('all', 'family')) AND ($2 = '' OR fm.body ILIKE '%'||$2||'%') AND ($3 = '' OR su.username = $3::citext)
		) z ORDER BY t DESC LIMIT $4`, channel, q, user, limit)
}

// POST /admin/v1/moderation/messages/{channel}/{id}/remove {reason}
// Deletes the message for everyone. The audit row keeps its text.
func (s *Server) handleAdminMessageRemove(w http.ResponseWriter, r *http.Request) {
	var p sensitivePayload
	if !decodeJSON(w, r, &p) || !requireReason(w, p) {
		return
	}
	channel, id := chi.URLParam(r, "channel"), chi.URLParam(r, "id")
	table := "messages"
	switch channel {
	case "dm", "district":
	case "family":
		table = "family_messages"
	default:
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "channel must be dm, district or family")
		return
	}
	s.adminTx(w, r, p, "ADMIN_REMOVE_MESSAGE", "message", channel+":"+id, func(ctx context.Context, tx pgx.Tx) (map[string]any, error) {
		var sender *string
		var body string
		err := tx.QueryRow(ctx, `DELETE FROM `+table+` WHERE id::text = $1 RETURNING sender_id::text, body`, id).Scan(&sender, &body)
		if err != nil {
			return nil, err
		}
		return map[string]any{"channel": channel, "senderId": sender, "body": body}, nil
	})
}
