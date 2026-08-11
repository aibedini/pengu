package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
)

func (s *Server) handleAdminFights(w http.ResponseWriter, r *http.Request) {
	q, version := strings.TrimSpace(r.URL.Query().Get("q")), strings.TrimSpace(r.URL.Query().Get("configVersion"))
	riskOnly := r.URL.Query().Get("riskOnly") == "true"
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('id',f.id,'foughtAt',f.created_at,'playerA',jsonb_build_object('id',ua.id,'username',ua.username),'playerB',jsonb_build_object('id',ub.id,'username',ub.username),'winnerId',CASE WHEN fa.result='WIN' THEN ua.id WHEN fb.result='WIN' THEN ub.id ELSE NULL END,'stakeCoins',COALESCE((SELECT (metadata->>'amount')::bigint FROM ledger_transactions WHERE reason='fight_stake' AND metadata->>'user_id' IN(ua.id::text,ub.id::text) AND metadata->>'night'=f.night::text LIMIT 1),0),'gameConfigVersion',f.config_version,'riskFlagged',(COALESCE(sa.risk_score,0)>=50 OR COALESCE(sb.risk_score,0)>=50),'settlementStatus',CASE f.status WHEN 'SETTLED' THEN 'SETTLED' WHEN 'CANCELLED' THEN 'FAILED' ELSE 'PENDING' END) FROM fights f JOIN fight_players fa ON fa.fight_id=f.id AND fa.side='PLAYER' JOIN users ua ON ua.id=fa.user_id JOIN fight_players fb ON fb.fight_id=f.id AND fb.side='OPPONENT' JOIN users ub ON ub.id=fb.user_id LEFT JOIN admin_risk_actions sa ON sa.user_id=ua.id LEFT JOIN admin_risk_actions sb ON sb.user_id=ub.id WHERE ($1='' OR f.id::text ILIKE '%'||$1||'%' OR ua.username::text ILIKE '%'||$1||'%' OR ub.username::text ILIKE '%'||$1||'%') AND ($2='' OR $2='ALL' OR f.config_version=$2) AND (NOT $3 OR COALESCE(sa.risk_score,0)>=50 OR COALESCE(sb.risk_score,0)>=50) ORDER BY f.created_at DESC LIMIT 500`, q, version, riskOnly)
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

func (s *Server) handleAdminFight(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var raw []byte
	err := s.store.Pool().QueryRow(r.Context(), `WITH players AS(SELECT fp.*,u.username,COALESCE(ps.level,1)level,COALESCE(ps.combat_rating,0)cr,COALESCE(rt.mmr,1000)mmr,row_number()OVER(ORDER BY CASE fp.side WHEN 'PLAYER' THEN 0 ELSE 1 END)rn FROM fight_players fp JOIN users u ON u.id=fp.user_id LEFT JOIN player_stats ps ON ps.user_id=u.id LEFT JOIN ratings rt ON rt.user_id=u.id WHERE fp.fight_id=$1),a AS(SELECT * FROM players WHERE rn=1),b AS(SELECT * FROM players WHERE rn=2) SELECT jsonb_build_object('id',f.id,'foughtAt',f.created_at,'playerA',jsonb_build_object('id',a.user_id,'username',a.username),'playerB',jsonb_build_object('id',b.user_id,'username',b.username),'winnerId',CASE WHEN a.result='WIN'THEN a.user_id WHEN b.result='WIN'THEN b.user_id ELSE NULL END,'stakeCoins',0,'gameConfigVersion',f.config_version,'riskFlagged',false,'settlementStatus',CASE f.status WHEN 'SETTLED'THEN'SETTLED'WHEN'CANCELLED'THEN'FAILED'ELSE'PENDING'END,'ratingBeforeA',a.mmr-a.rating_delta,'ratingBeforeB',b.mmr-b.rating_delta,'combatRatingA',a.cr,'combatRatingB',b.cr,'levelA',a.level,'levelB',b.level,'loadoutA','[]'::jsonb,'loadoutB','[]'::jsonb,'dailyBonusA',0,'dailyBonusB',0,'replayEvents',COALESCE((SELECT jsonb_agg(jsonb_build_object('seq',e.seq,'actor',CASE e.actor WHEN 'PLAYER'THEN'A'WHEN'OPPONENT'THEN'B'ELSE'SYSTEM'END,'kind',e.type,'description',COALESCE(e.data->>'description',e.type),'hpA',COALESCE((e.data->>'hpPlayer')::int,(e.data->>'playerHp')::int,0),'hpB',COALESCE((e.data->>'hpOpponent')::int,(e.data->>'opponentHp')::int,0))ORDER BY e.seq)FROM fight_events e WHERE e.fight_id=f.id),'[]'::jsonb),'settlement',CASE WHEN f.settled_at IS NULL THEN NULL ELSE jsonb_build_object('winnerPayout',GREATEST(a.coins_delta,b.coins_delta),'loserPayout',LEAST(a.coins_delta,b.coins_delta),'ledgerTxId',COALESCE((SELECT id::text FROM ledger_transactions WHERE metadata->>'fight_id'=f.id::text ORDER BY created_at DESC LIMIT 1),''))END,'riskIndicators','[]'::jsonb) FROM fights f,a,b WHERE f.id=$1`, id).Scan(&raw)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(raw)
}

func (s *Server) handleAdminNightControl(w http.ResponseWriter, r *http.Request) {
	var raw []byte
	if err := s.store.Pool().QueryRow(r.Context(), `SELECT value FROM admin_runtime_state WHERE key='night_control'`).Scan(&raw); err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(raw)
}

func (s *Server) handleAdminNightControlAction(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Action    string  `json:"action"`
		JobID     *string `json:"jobId"`
		Reason    string  `json:"reason"`
		Reference string  `json:"reference"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	p := sensitivePayload{req.Reason, req.Reference}
	if !requireReason(w, p) || (req.Action != "PAUSE" && req.Action != "RESUME" && req.Action != "RETRY") {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "invalid night-control action")
		return
	}
	session := adminSessionFromContext(r.Context())
	tx, err := s.store.Pool().Begin(r.Context())
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var raw []byte
	if err = tx.QueryRow(r.Context(), `SELECT value FROM admin_runtime_state WHERE key='night_control' FOR UPDATE`).Scan(&raw); err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	var state map[string]any
	_ = json.Unmarshal(raw, &state)
	switch req.Action {
	case "PAUSE":
		state["paused"] = true
		state["pauseReason"] = p.Reason
	case "RESUME":
		state["paused"] = false
		state["pauseReason"] = nil
	case "RETRY":
		if req.JobID == nil || *req.JobID == "" {
			writeError(w, http.StatusBadRequest, CodeInvalidRequest, "jobId required for RETRY")
			return
		}
		state["failedJobs"] = []any{}
	}
	_, err = tx.Exec(r.Context(), `UPDATE admin_runtime_state SET value=$1,updated_by=$2,updated_at=now() WHERE key='night_control'`, state, session.AdminID)
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, "ADMIN_NIGHT_"+req.Action, "night_job", func() string {
			if req.JobID == nil {
				return "pipeline"
			}
			return *req.JobID
		}(), p, requestID(r), nil)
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

func (s *Server) handleAdminFightEmergencyStop(w http.ResponseWriter, r *http.Request) {
	var p sensitivePayload
	if !decodeJSON(w, r, &p) || !requireReason(w, p) {
		return
	}
	session := adminSessionFromContext(r.Context())
	tx, err := s.store.Pool().Begin(r.Context())
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	state := map[string]any{"paused": true, "pauseReason": p.Reason, "status": "PAUSED", "failedJobs": []any{}}
	_, err = tx.Exec(r.Context(), `UPDATE admin_runtime_state SET value=$1,updated_by=$2,updated_at=now() WHERE key='night_control'`, state, session.AdminID)
	if err == nil {
		_, err = tx.Exec(r.Context(), `UPDATE admin_runtime_state SET value=jsonb_set(jsonb_set(jsonb_set(value,'{paused}','true'::jsonb),'{pausedBy}',to_jsonb($2::text)),'{pauseReason}',to_jsonb($3::text)),updated_by=$1,updated_at=now() WHERE key='emergency:NEW_FIGHTS'`, session.AdminID, session.DisplayName, p.Reason)
	}
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, "ADMIN_PAUSE_NEW_FIGHTS", "system", "fights", p, requestID(r), nil)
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
