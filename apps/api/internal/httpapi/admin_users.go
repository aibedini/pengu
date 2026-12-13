package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

func (s *Server) handleAdminDashboard(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var active, waitlisted, invited, eligible, matches, cash, voucher, deposits, withdrawals, risks, failures int64
	err := s.store.Pool().QueryRow(ctx, `SELECT
		count(*) FILTER (WHERE a.status='ACTIVE'), count(*) FILTER (WHERE a.status='WAITLISTED'),
		count(*) FILTER (WHERE a.status='INVITED'), count(*) FILTER (WHERE a.status='ACTIVE'),
		(SELECT count(*) FROM fights WHERE night=CURRENT_DATE),
		COALESCE((SELECT sum(e.amount) FROM ledger_entries e JOIN ledger_accounts la ON la.id=e.account_id WHERE la.user_id IS NOT NULL AND la.currency='CASH_COINS'),0),
		COALESCE((SELECT sum(e.amount) FROM ledger_entries e JOIN ledger_accounts la ON la.id=e.account_id WHERE la.user_id IS NOT NULL AND la.currency='VOUCHER_COINS'),0),
		(SELECT count(*) FROM deposits WHERE status IN ('PENDING','CONFIRMING')),
		(SELECT count(*) FROM withdrawals WHERE status IN ('REQUESTED','PENDING_REVIEW')),
		(SELECT count(*) FROM admin_risk_actions WHERE risk_score>=50),
		(SELECT count(*) FROM fights WHERE status='CANCELLED' AND night>=CURRENT_DATE-interval '1 day')
		FROM admissions a`).Scan(&active, &waitlisted, &invited, &eligible, &matches, &cash, &voucher, &deposits, &withdrawals, &risks, &failures)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	var nightStatus string
	var lockedAt, startedAt, completedAt *time.Time
	_ = s.store.Pool().QueryRow(ctx, `SELECT CASE WHEN completed_at IS NOT NULL THEN 'COMPLETED' WHEN started_at IS NOT NULL THEN 'SIMULATING' WHEN locked_at IS NOT NULL THEN 'LOCKING' ELSE 'NOT_STARTED' END,locked_at,started_at,completed_at FROM night_runs WHERE night=CURRENT_DATE`).Scan(&nightStatus, &lockedAt, &startedAt, &completedAt)
	if nightStatus == "" {
		nightStatus = "NOT_STARTED"
	}
	rows, err := s.store.Pool().Query(ctx, `SELECT jsonb_build_object('id',id,'severity',severity,'message',message,'createdAt',created_at,'acknowledged',acknowledged) FROM ops_alerts ORDER BY created_at DESC LIMIT 20`)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	alerts, err := scanJSONRows(rows)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"activePlayers": active, "waitlistedPlayers": waitlisted, "invitedPlayers": invited, "eligibleForTonight": eligible,
		"tonightMatchCount": matches, "playersMissingFightBalance": 0, "totalCashCoins": cash, "totalVoucherCoins": voucher,
		"pendingDeposits": deposits, "pendingWithdrawals": withdrawals, "riskAlerts": risks, "fightFailures": failures,
		"systemStatus": "OPERATIONAL", "nightFight": map[string]any{"status": nightStatus, "eligiblePlayers": eligible, "expectedMatches": eligible / 2, "unmatchedPlayers": eligible % 2, "lockedLoadouts": 0, "lockedStakes": 0, "matchmakingAt": startedAt, "simulationStatus": stageStatus(startedAt, completedAt), "settlementStatus": stageStatus(completedAt, completedAt)}, "alerts": alerts,
	})
}

func stageStatus(started, done *time.Time) string {
	if done != nil {
		return "DONE"
	}
	if started != nil {
		return "RUNNING"
	}
	return "PENDING"
}

func (s *Server) handleAdminAudit(w http.ResponseWriter, r *http.Request) {
	page, pageSize := queryInt(r, "page", 1, 1, 1000000), queryInt(r, "pageSize", 50, 1, 200)
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	target := strings.TrimSpace(r.URL.Query().Get("targetId"))
	adminID := strings.TrimSpace(r.URL.Query().Get("adminId"))
	where := ` WHERE ($1 = '' OR e.action ILIKE '%'||$1||'%' OR e.reason ILIKE '%'||$1||'%' OR e.target_id ILIKE '%'||$1||'%' OR COALESCE(a.display_name,'') ILIKE '%'||$1||'%')
		AND ($2 = '' OR e.target_id = $2) AND ($3 = '' OR e.admin_id::text = $3) `
	var total int
	if err := s.store.Pool().QueryRow(r.Context(), `SELECT count(*) FROM admin_audit_events e LEFT JOIN admin_accounts a ON a.id=e.admin_id`+where, q, target, adminID).Scan(&total); err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('id',e.id,'adminId',e.admin_id,'adminName',COALESCE(a.display_name,'System'),'action',e.action,'targetType',e.target_type,'targetId',e.target_id,'reason',e.reason,'reference',e.reference,'requestId',e.request_id,'metadata',e.metadata,'createdAt',e.created_at) FROM admin_audit_events e LEFT JOIN admin_accounts a ON a.id=e.admin_id`+where+`ORDER BY e.created_at DESC LIMIT $4 OFFSET $5`, q, target, adminID, pageSize, (page-1)*pageSize)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	items, err := scanJSONRows(rows)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "total": total, "page": page, "pageSize": pageSize})
}

func (s *Server) handleAdminUsers(w http.ResponseWriter, r *http.Request) {
	page, pageSize := queryInt(r, "page", 1, 1, 1000000), queryInt(r, "pageSize", 20, 1, 200)
	q, status := strings.TrimSpace(r.URL.Query().Get("q")), strings.TrimSpace(r.URL.Query().Get("status"))
	if status == "ALL" {
		status = ""
	}
	where := `WHERE ($1='' OR u.username::text ILIKE '%'||$1||'%' OR u.id::text ILIKE '%'||$1||'%' OR COALESCE(u.referral_code,'') ILIKE '%'||$1||'%' OR COALESCE(w.address,'') ILIKE '%'||$1||'%') AND ($2='' OR a.status=$2)`
	var total int
	if err := s.store.Pool().QueryRow(r.Context(), `SELECT count(*) FROM users u JOIN admissions a ON a.user_id=u.id LEFT JOIN wallets w ON w.user_id=u.id `+where, q, status).Scan(&total); err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object(
		'id',u.id,'username',u.username,'status',a.status,'joinedAt',u.created_at,'activatedAt',a.activated_at,
		'level',COALESCE(ps.level,1),'rating',COALESCE(rt.mmr,1000),'combatRating',COALESCE(ps.combat_rating,0),
		'cashCoins',COALESCE(lb.cash,0),'voucherCoins',COALESCE(lb.voucher,0),'walletAddress',w.address,
		'referralCode',COALESCE(u.referral_code,''),'referredBy',ru.username,'lastActiveAt',COALESCE(se.last_active,u.created_at),
		'riskScore',COALESCE(ra.risk_score,0))
		FROM users u JOIN admissions a ON a.user_id=u.id LEFT JOIN wallets w ON w.user_id=u.id
		LEFT JOIN player_stats ps ON ps.user_id=u.id LEFT JOIN ratings rt ON rt.user_id=u.id
		LEFT JOIN referrals ref ON ref.referred_user_id=u.id LEFT JOIN users ru ON ru.id=ref.referrer_user_id
		LEFT JOIN admin_risk_actions ra ON ra.user_id=u.id
		LEFT JOIN LATERAL (SELECT max(created_at) last_active FROM sessions WHERE user_id=u.id) se ON true
		LEFT JOIN LATERAL (SELECT COALESCE(sum(e.amount) FILTER(WHERE la.currency='CASH_COINS'),0) cash,COALESCE(sum(e.amount) FILTER(WHERE la.currency='VOUCHER_COINS'),0) voucher FROM ledger_accounts la LEFT JOIN ledger_entries e ON e.account_id=la.id WHERE la.user_id=u.id) lb ON true `+where+` ORDER BY COALESCE(se.last_active,u.created_at) DESC LIMIT $3 OFFSET $4`, q, status, pageSize, (page-1)*pageSize)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	items, err := scanJSONRows(rows)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "total": total, "page": page, "pageSize": pageSize})
}

func (s *Server) handleAdminUser(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('id',u.id,'username',u.username,'status',a.status,'joinedAt',u.created_at,'activatedAt',a.activated_at,'level',COALESCE(ps.level,1),'rating',COALESCE(rt.mmr,1000),'combatRating',COALESCE(ps.combat_rating,0),'cashCoins',COALESCE(lb.cash,0),'voucherCoins',COALESCE(lb.voucher,0),'walletAddress',w.address,'referralCode',COALESCE(u.referral_code,''),'referredBy',ru.username,'lastActiveAt',COALESCE(se.last_active,u.created_at),'riskScore',COALESCE(ra.risk_score,0),'email',NULL,'fightHistory','[]'::jsonb,'depositHistory','[]'::jsonb,'withdrawalHistory','[]'::jsonb,'riskReasonCodes',COALESCE(ra.reason_codes,'[]'::jsonb)) FROM users u JOIN admissions a ON a.user_id=u.id LEFT JOIN wallets w ON w.user_id=u.id LEFT JOIN player_stats ps ON ps.user_id=u.id LEFT JOIN ratings rt ON rt.user_id=u.id LEFT JOIN referrals ref ON ref.referred_user_id=u.id LEFT JOIN users ru ON ru.id=ref.referrer_user_id LEFT JOIN admin_risk_actions ra ON ra.user_id=u.id LEFT JOIN LATERAL(SELECT max(created_at) last_active FROM sessions WHERE user_id=u.id)se ON true LEFT JOIN LATERAL(SELECT COALESCE(sum(e.amount)FILTER(WHERE la.currency='CASH_COINS'),0)cash,COALESCE(sum(e.amount)FILTER(WHERE la.currency='VOUCHER_COINS'),0)voucher FROM ledger_accounts la LEFT JOIN ledger_entries e ON e.account_id=la.id WHERE la.user_id=u.id)lb ON true WHERE u.id=$1`, id)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	items, err := scanJSONRows(rows)
	if err != nil || len(items) == 0 {
		if err == nil {
			err = pgx.ErrNoRows
		}
		s.writeAdminDBError(w, err)
		return
	}
	var detail map[string]any
	_ = json.Unmarshal(items[0], &detail)
	detail["fightHistory"] = s.adminUserFightHistory(r, id)
	detail["depositHistory"] = s.adminUserDeposits(r, id)
	detail["withdrawalHistory"] = s.adminUserWithdrawals(r, id)
	writeJSON(w, http.StatusOK, detail)
}

func (s *Server) adminUserFightHistory(r *http.Request, id string) []json.RawMessage {
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('id',f.id,'foughtAt',f.created_at,'opponentId',ou.id,'opponentUsername',ou.username,'result',fp.result,'stakeCoins',0,'ratingDelta',fp.rating_delta,'gameConfigVersion',f.config_version) FROM fight_players fp JOIN fights f ON f.id=fp.fight_id LEFT JOIN fight_players op ON op.fight_id=f.id AND op.user_id<>fp.user_id LEFT JOIN users ou ON ou.id=op.user_id WHERE fp.user_id=$1 ORDER BY f.created_at DESC LIMIT 50`, id)
	if err != nil {
		return []json.RawMessage{}
	}
	v, err := scanJSONRows(rows)
	if err != nil {
		return []json.RawMessage{}
	}
	return v
}
func (s *Server) adminUserDeposits(r *http.Request, id string) []json.RawMessage {
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('id',id,'createdAt',created_at,'amount',COALESCE(amount_usdt,0),'token',token,'network',network,'status',CASE status WHEN 'PENDING' THEN 'DETECTED' WHEN 'CONFIRMING' THEN 'VERIFYING' ELSE status END,'txHash',tx_hash) FROM deposits WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50`, id)
	if err != nil {
		return []json.RawMessage{}
	}
	v, err := scanJSONRows(rows)
	if err != nil {
		return []json.RawMessage{}
	}
	return v
}
func (s *Server) adminUserWithdrawals(r *http.Request, id string) []json.RawMessage {
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('id',id,'requestedAt',created_at,'amount',amount_coins,'fee',fee_usdt,'netAmount',GREATEST(amount_coins-fee_usdt::bigint,0),'status',status,'walletAddress',COALESCE(wallet_address,'')) FROM withdrawals WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50`, id)
	if err != nil {
		return []json.RawMessage{}
	}
	v, err := scanJSONRows(rows)
	if err != nil {
		return []json.RawMessage{}
	}
	return v
}

func (s *Server) transitionAdminUser(w http.ResponseWriter, r *http.Request, next, action string) {
	var p sensitivePayload
	if !decodeJSON(w, r, &p) || !requireReason(w, p) {
		return
	}
	id := chi.URLParam(r, "id")
	session := adminSessionFromContext(r.Context())
	tx, err := s.store.Pool().Begin(r.Context())
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var old string
	if err = tx.QueryRow(r.Context(), `SELECT status FROM admissions WHERE user_id=$1 FOR UPDATE`, id).Scan(&old); err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	if old == "ACTIVE" && next == "SUSPENDED" {
		_, err = tx.Exec(r.Context(), `UPDATE capacity_counters SET active_count=GREATEST(active_count-1,0) WHERE id=true`)
	}
	if err == nil && old == "SUSPENDED" && next == "ACTIVE" {
		var count int
		err = tx.QueryRow(r.Context(), `SELECT active_count FROM capacity_counters WHERE id=true FOR UPDATE`).Scan(&count)
		if err == nil && count >= s.cfg.PlayerCap() {
			writeError(w, http.StatusConflict, CodeConflict, "active player capacity reached")
			return
		}
		if err == nil {
			_, err = tx.Exec(r.Context(), `UPDATE capacity_counters SET active_count=active_count+1 WHERE id=true`)
		}
	}
	if err == nil {
		_, err = tx.Exec(r.Context(), `UPDATE admissions SET status=$2,invited_at=CASE WHEN $2='INVITED' THEN now() ELSE invited_at END,invite_expires_at=CASE WHEN $2='INVITED' THEN now()+interval '48 hours' ELSE invite_expires_at END,suspended_at=CASE WHEN $2='SUSPENDED' THEN now() ELSE NULL END WHERE user_id=$1`, id, next)
	}
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, action, "user", id, p, requestID(r), map[string]any{"from": old, "to": next})
	}
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
func (s *Server) handleAdminInviteUser(w http.ResponseWriter, r *http.Request) {
	s.transitionAdminUser(w, r, "INVITED", "ADMIN_INVITE_USER")
}
func (s *Server) handleAdminCancelInvite(w http.ResponseWriter, r *http.Request) {
	s.transitionAdminUser(w, r, "WAITLISTED", "ADMIN_CANCEL_INVITE")
}
func (s *Server) handleAdminSuspendUser(w http.ResponseWriter, r *http.Request) {
	s.transitionAdminUser(w, r, "SUSPENDED", "ADMIN_SUSPEND_USER")
}
func (s *Server) handleAdminUnsuspendUser(w http.ResponseWriter, r *http.Request) {
	s.transitionAdminUser(w, r, "ACTIVE", "ADMIN_UNSUSPEND_USER")
}

func (s *Server) handleAdminWaitlist(w http.ResponseWriter, r *http.Request) {
	var active, total int
	var oldest *time.Time
	if err := s.store.Pool().QueryRow(r.Context(), `SELECT count(*) FILTER(WHERE status='ACTIVE'),count(*) FILTER(WHERE status='WAITLISTED'),min(u.created_at) FILTER(WHERE a.status='WAITLISTED') FROM admissions a JOIN users u ON u.id=a.user_id`).Scan(&active, &total, &oldest); err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('id',u.id,'username',u.username,'position',COALESCE(a.waitlist_position,0),'signedUpAt',u.created_at,'referralCode',u.referral_code,'invitedAt',a.invited_at,'inviteExpiresAt',a.invite_expires_at,'status',CASE WHEN a.status='WAITLISTED' THEN 'WAITING' WHEN a.status='INVITED' AND a.invite_expires_at<now() THEN 'EXPIRED' ELSE 'INVITED' END) FROM admissions a JOIN users u ON u.id=a.user_id WHERE a.status IN ('WAITLISTED','INVITED') ORDER BY a.waitlist_position NULLS LAST LIMIT 500`)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	items, err := scanJSONRows(rows)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"totalWaiting": total, "oldestSignupAt": oldest, "invitationsAvailable": max(0, s.cfg.PlayerCap()-active), "activePlayerCount": active, "maxActivePlayers": s.cfg.MaxActivePlayers, "inviteExpiryHours": 48, "entries": items})
}

func (s *Server) handleAdminInviteWaitlist(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Count     int    `json:"count"`
		Reason    string `json:"reason"`
		Reference string `json:"reference"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	p := sensitivePayload{req.Reason, req.Reference}
	if !requireReason(w, p) || req.Count < 1 || req.Count > 1000 {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "count must be 1-1000")
		return
	}
	session := adminSessionFromContext(r.Context())
	tx, err := s.store.Pool().Begin(r.Context())
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var active int
	if err = tx.QueryRow(r.Context(), `SELECT active_count FROM capacity_counters WHERE id=true FOR UPDATE`).Scan(&active); err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	limit := min(req.Count, max(0, s.cfg.PlayerCap()-active))
	rows, err := tx.Query(r.Context(), `SELECT user_id FROM admissions WHERE status='WAITLISTED' ORDER BY waitlist_position FOR UPDATE SKIP LOCKED LIMIT $1`, limit)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	ids := []string{}
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			break
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err == nil && len(ids) > 0 {
		_, err = tx.Exec(r.Context(), `UPDATE admissions SET status='INVITED',invited_at=now(),invite_expires_at=now()+interval '48 hours',waitlist_position=NULL WHERE user_id=ANY($1::uuid[])`, ids)
	}
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, "ADMIN_INVITE_WAITLIST", "waitlist", "batch", p, requestID(r), map[string]any{"requested": req.Count, "invited": len(ids)})
	}
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"invited": len(ids), "skipped": req.Count - len(ids)})
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}
func max(a, b int) int {
	if a > b {
		return a
	}
	return b
}
