package httpapi

import (
	"encoding/json"
	"net/http"
	"runtime"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

func (s *Server) handleAdminRiskUsers(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('userId',u.id,'username',u.username,'status',a.status,'riskScore',COALESCE(ra.risk_score,0),'reasonCodes',COALESCE(ra.reason_codes,'[]'::jsonb),'action',CASE COALESCE(ra.action,'')WHEN'SUSPEND'THEN'SUSPENDED'WHEN''THEN'NONE'ELSE ra.action END,'flaggedAt',COALESCE(ra.updated_at,u.created_at)) FROM users u JOIN admissions a ON a.user_id=u.id LEFT JOIN admin_risk_actions ra ON ra.user_id=u.id WHERE ra.user_id IS NOT NULL OR a.status='SUSPENDED' ORDER BY COALESCE(ra.risk_score,0)DESC`)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	items, err := scanJSONRows(rows)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, items)
}

func (s *Server) handleAdminRiskRelationships(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('fromUserId',from_id,'toUserId',to_id,'kind',kind,'weight',weight)FROM(SELECT referrer_user_id from_id,referred_user_id to_id,'REFERRAL' kind,1.0 weight FROM referrals UNION ALL SELECT least(a.user_id,b.user_id),greatest(a.user_id,b.user_id),'REPEATED_OPPONENT',count(*)::numeric FROM fight_players a JOIN fight_players b ON b.fight_id=a.fight_id AND a.user_id<b.user_id GROUP BY least(a.user_id,b.user_id),greatest(a.user_id,b.user_id)HAVING count(*)>=2)r ORDER BY weight DESC LIMIT 1000`)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	items, err := scanJSONRows(rows)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, items)
}

func (s *Server) handleAdminRiskAction(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Action      string   `json:"action"`
		Reason      string   `json:"reason"`
		Reference   string   `json:"reference"`
		ReasonCodes []string `json:"reasonCodes"`
		RiskScore   int      `json:"riskScore"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	valid := map[string]bool{"OBSERVE": true, "RESTRICT_WITHDRAWAL": true, "MANUAL_REVIEW": true, "SUSPEND": true}
	p := sensitivePayload{req.Reason, req.Reference}
	if !valid[req.Action] || !requireReason(w, p) || req.RiskScore < 0 || req.RiskScore > 100 {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "invalid risk action")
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
	_, err = tx.Exec(r.Context(), `INSERT INTO admin_risk_actions(user_id,action,reason_codes,risk_score,admin_id,reason)VALUES($1,$2,$3,$4,$5,$6)ON CONFLICT(user_id)DO UPDATE SET action=EXCLUDED.action,reason_codes=EXCLUDED.reason_codes,risk_score=EXCLUDED.risk_score,admin_id=EXCLUDED.admin_id,reason=EXCLUDED.reason,updated_at=now()`, id, req.Action, req.ReasonCodes, req.RiskScore, session.AdminID, p.Reason)
	if err == nil && req.Action == "SUSPEND" {
		var old string
		_ = tx.QueryRow(r.Context(), `SELECT status FROM admissions WHERE user_id=$1 FOR UPDATE`, id).Scan(&old)
		_, err = tx.Exec(r.Context(), `UPDATE admissions SET status='SUSPENDED',suspended_at=now() WHERE user_id=$1`, id)
		if err == nil && old == "ACTIVE" {
			_, err = tx.Exec(r.Context(), `UPDATE capacity_counters SET active_count=GREATEST(active_count-1,0) WHERE id=true`)
		}
	}
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, "ADMIN_RISK_"+req.Action, "user", id, p, requestID(r), map[string]any{"riskScore": req.RiskScore, "reasonCodes": req.ReasonCodes})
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

func (s *Server) handleAdminAnalytics(w http.ResponseWriter, r *http.Request) {
	var dau, wait, invited, active, fighters, buyers, totalActive int64
	_ = s.store.Pool().QueryRow(r.Context(), `SELECT(SELECT count(DISTINCT user_id)FROM sessions WHERE created_at>=now()-interval'1 day'),count(*)FILTER(WHERE status='WAITLISTED'),count(*)FILTER(WHERE status='INVITED'),count(*)FILTER(WHERE status='ACTIVE'),(SELECT count(DISTINCT user_id)FROM fight_players fp JOIN fights f ON f.id=fp.fight_id WHERE f.night=CURRENT_DATE),(SELECT count(DISTINCT metadata->>'user_id')FROM ledger_transactions WHERE reason='market_purchase'AND created_at>=CURRENT_DATE),count(*)FILTER(WHERE status='ACTIVE')FROM admissions`).Scan(&dau, &wait, &invited, &active, &fighters, &buyers, &totalActive)
	pct := func(a, b int64) float64 {
		if b == 0 {
			return 0
		}
		return float64(a) * 100 / float64(b)
	}
	var wins, losses, draws int64
	_ = s.store.Pool().QueryRow(r.Context(), `SELECT count(*)FILTER(WHERE result='WIN'),count(*)FILTER(WHERE result='LOSS'),count(*)FILTER(WHERE result='DRAW')FROM fight_players`).Scan(&wins, &losses, &draws)
	rows, _ := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('bucket',(width_bucket(mmr,0,3000,6)*500)::text,'players',count(*))FROM ratings GROUP BY width_bucket(mmr,0,3000,6)ORDER BY 1`)
	ratingBuckets, _ := scanJSONRows(rows)
	itemRows, _ := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('itemCode',i.code,'pickRatePct',0,'winRatePct',0,'ratingAdjustedDelta',0,'overpoweredFlag',false)FROM items i ORDER BY i.code`)
	itemPerformance, _ := scanJSONRows(itemRows)
	ret, _ := s.retention(r.Context())
	_ = s.store.Pool().QueryRow(r.Context(), `SELECT count(*) FROM player_days WHERE day=$1::date`, s.gameDay(time.Now())).Scan(&dau)
	writeJSON(w, http.StatusOK, map[string]any{"dailyActiveUsers": dau, "activationRatePct": pct(active, active+wait+invited), "funnel": append([]any{map[string]any{"stage": "waitlist", "users": wait}, map[string]any{"stage": "invite", "users": invited}, map[string]any{"stage": "active", "users": active}}, funnelAny(s.funnel(r.Context()))...), "dailyFightParticipationPct": pct(fighters, totalActive), "marketplaceConversionPct": pct(buyers, totalActive), "avgItemSpend": 0, "retentionD1Pct": ret[0].Percent, "retentionD7Pct": ret[1].Percent, "retentionD30Pct": ret[2].Percent, "winLossDistribution": map[string]int64{"wins": wins, "losses": losses, "draws": draws}, "ratingBuckets": ratingBuckets, "taskCompletionPct": 0, "itemPerformance": itemPerformance})
}

func (s *Server) handleAdminSystem(w http.ResponseWriter, r *http.Request) {
	start := time.Now()
	err := s.store.Ping(r.Context())
	latency := time.Since(start).Milliseconds()
	var conns, maxConns int
	_ = s.store.Pool().QueryRow(r.Context(), `SELECT count(*),(SELECT setting::int FROM pg_settings WHERE name='max_connections')FROM pg_stat_activity`).Scan(&conns, &maxConns)
	var m runtime.MemStats
	runtime.ReadMemStats(&m)
	var lastRun *time.Time
	var status string
	var duration int
	_ = s.store.Pool().QueryRow(r.Context(), `SELECT completed_at,CASE WHEN completed_at IS NOT NULL THEN'OK'ELSE'FAILED'END,COALESCE(extract(epoch FROM completed_at-started_at)::int,0)FROM night_runs ORDER BY night DESC LIMIT 1`).Scan(&lastRun, &status, &duration)
	if status == "" {
		status = "FAILED"
	}
	writeJSON(w, http.StatusOK, map[string]any{"apiUptimePct": 100, "cpuPct": 0, "ramPct": float64(m.Alloc) / float64(max(1, int(m.Sys))) * 100, "diskPct": 0, "pgConnections": conns, "pgMaxConnections": maxConns, "pgLatencyMs": latency, "workerStatus": func() string {
		if err == nil {
			return "UP"
		}
		return "DOWN"
	}(), "nightlyJob": map[string]any{"lastRunAt": lastRun, "status": status, "durationSec": duration}, "backup": map[string]any{"lastSuccessAt": nil, "sizeMb": 0, "lastRestoreTestAt": nil, "overdue": true}, "rpc": []any{map[string]any{"name": "BSC primary", "role": "PRIMARY", "up": true, "latencyMs": 0}, map[string]any{"name": "BSC fallback", "role": "FALLBACK", "up": true, "latencyMs": 0}}})
}

func (s *Server) handleAdminEmergency(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Pool().Query(r.Context(), `SELECT value FROM admin_runtime_state WHERE key LIKE'emergency:%'ORDER BY key`)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	items, err := scanJSONRows(rows)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, items)
}

func validEmergencyKey(key string) bool {
	switch key {
	case "DEPOSITS", "WITHDRAWALS", "MARKETPLACE", "NEW_FIGHTS", "WAITLIST_ONLY":
		return true
	}
	return false
}
func (s *Server) handleAdminEmergencyAction(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Paused    bool   `json:"paused"`
		Reason    string `json:"reason"`
		Reference string `json:"reference"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	key := chi.URLParam(r, "key")
	p := sensitivePayload{req.Reason, req.Reference}
	if !validEmergencyKey(key) || !requireReason(w, p) {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "invalid emergency subsystem")
		return
	}
	session := adminSessionFromContext(r.Context())
	tx, err := s.store.Pool().Begin(r.Context())
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	pausedAt := any(nil)
	pausedBy := any(nil)
	pauseReason := any(nil)
	if req.Paused {
		pausedAt = time.Now()
		pausedBy = session.DisplayName
		pauseReason = p.Reason
	}
	label := strings.ReplaceAll(strings.ToLower(key), "_", " ")
	if label != "" {
		label = strings.ToUpper(label[:1]) + label[1:]
	}
	value := map[string]any{"key": key, "label": label, "paused": req.Paused, "pausedBy": pausedBy, "pausedAt": pausedAt, "pauseReason": pauseReason}
	_, err = tx.Exec(r.Context(), `INSERT INTO admin_runtime_state(key,value,updated_by)VALUES('emergency:'||$1,$2,$3)ON CONFLICT(key)DO UPDATE SET value=EXCLUDED.value,updated_by=EXCLUDED.updated_by,updated_at=now()`, key, value, session.AdminID)
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, func() string {
			if req.Paused {
				return "ADMIN_PAUSE_" + key
			}
			return "ADMIN_RESUME_" + key
		}(), "subsystem", key, p, requestID(r), nil)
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

func (s *Server) handleAdminConfigs(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('version',g.version,'state',g.state,'values',g.values,'createdBy',COALESCE(c.display_name,'System'),'reviewedBy',rv.display_name,'publishedAt',g.published_at)FROM game_configs g LEFT JOIN admin_accounts c ON c.id=g.created_by LEFT JOIN admin_accounts rv ON rv.id=g.reviewed_by ORDER BY g.created_at DESC`)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	items, err := scanJSONRows(rows)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, items)
}
func (s *Server) handleAdminFlags(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('key',key,'enabled',enabled,'description',description)FROM feature_flags ORDER BY key`)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	items, err := scanJSONRows(rows)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, items)
}
func (s *Server) handleAdminFlagToggle(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Enabled   bool   `json:"enabled"`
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
	key := chi.URLParam(r, "key")
	session := adminSessionFromContext(r.Context())
	tx, err := s.store.Pool().Begin(r.Context())
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	tag, err := tx.Exec(r.Context(), `UPDATE feature_flags SET enabled=$2,updated_by=$3,updated_at=now()WHERE key=$1`, key, req.Enabled, session.AdminID)
	if err == nil && tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, CodeNotFound, "feature flag not found")
		return
	}
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, "ADMIN_TOGGLE_FLAG", "feature_flag", key, p, requestID(r), map[string]any{"enabled": req.Enabled})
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
func (s *Server) handleAdminConfigPublish(w http.ResponseWriter, r *http.Request) {
	var p sensitivePayload
	if !decodeJSON(w, r, &p) || !requireReason(w, p) {
		return
	}
	version := chi.URLParam(r, "version")
	session := adminSessionFromContext(r.Context())
	tx, err := s.store.Pool().Begin(r.Context())
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	tag, err := tx.Exec(r.Context(), `UPDATE game_configs SET state='PUBLISHED',reviewed_by=$2,published_at=now()WHERE version=$1 AND state='DRAFT'`, version, session.AdminID)
	if err == nil && tag.RowsAffected() == 0 {
		writeError(w, http.StatusConflict, CodeConflict, "only DRAFT config can be published")
		return
	}
	if err == nil {
		_, err = tx.Exec(r.Context(), `UPDATE game_configs SET state='SUPERSEDED'WHERE version<>$1 AND state='PUBLISHED'`, version)
	}
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, "ADMIN_PUBLISH_GAME_CONFIG", "game_config", version, p, requestID(r), nil)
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

func (s *Server) handleAdminSupportNotes(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('id',n.id,'userId',n.user_id,'adminName',a.display_name,'note',n.note,'createdAt',n.created_at,'escalatedTo',n.escalated_to)FROM admin_support_notes n JOIN admin_accounts a ON a.id=n.admin_id WHERE n.user_id=$1 ORDER BY n.created_at DESC`, chi.URLParam(r, "id"))
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	items, err := scanJSONRows(rows)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, items)
}
func (s *Server) handleAdminSupportNoteCreate(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Note       string  `json:"note"`
		EscalateTo *string `json:"escalateTo"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	req.Note = strings.TrimSpace(req.Note)
	if req.Note == "" || (req.EscalateTo != nil && *req.EscalateTo != "FINANCE" && *req.EscalateTo != "RISK") {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "invalid support note")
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
	var raw []byte
	err = tx.QueryRow(r.Context(), `WITH ins AS(INSERT INTO admin_support_notes(user_id,admin_id,note,escalated_to)VALUES($1,$2,$3,$4)RETURNING*)SELECT jsonb_build_object('id',ins.id,'userId',ins.user_id,'adminName',$5::text,'note',ins.note,'createdAt',ins.created_at,'escalatedTo',ins.escalated_to)FROM ins`, id, session.AdminID, req.Note, req.EscalateTo, session.DisplayName).Scan(&raw)
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, "ADMIN_SUPPORT_NOTE", "user", id, sensitivePayload{Reason: "Support note created"}, requestID(r), map[string]any{"escalatedTo": req.EscalateTo})
	}
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusCreated)
	_, _ = w.Write(raw)
}

var _ = json.RawMessage{}
