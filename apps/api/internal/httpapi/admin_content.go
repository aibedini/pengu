package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	"pengu/internal/ledger"
)

func (s *Server) handleAdminPenguin(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	var raw []byte
	err := s.store.Pool().QueryRow(r.Context(), `SELECT jsonb_build_object('userId',u.id,'level',COALESCE(ps.level,1),'baseStats',jsonb_build_object('power',COALESCE(ps.power,0),'guard',COALESCE(ps.guard,0),'speed',COALESCE(ps.speed,0),'tactics',COALESCE(ps.tactics,0)),'finalStats',jsonb_build_object('power',COALESCE(ps.power,0)+COALESCE(eq.power,0),'guard',COALESCE(ps.guard,0)+COALESCE(eq.guard,0),'speed',COALESCE(ps.speed,0)+COALESCE(eq.speed,0),'tactics',COALESCE(ps.tactics,0)+COALESCE(eq.tactics,0)),'combatRating',COALESCE(ps.combat_rating,0),'combatRatingBreakdown',jsonb_build_array(jsonb_build_object('source','Base stats','delta',COALESCE(ps.combat_rating,0)),jsonb_build_object('source','Equipment','delta',COALESCE(eq.power+eq.guard+eq.speed+eq.tactics,0))),'equipment',COALESCE(eq.items,'[]'::jsonb),'dailyPrepBonus',jsonb_build_object('points',COALESCE(prep.points,0),'effectiveBoostPct',LEAST(COALESCE(prep.points,0),10),'cap',10),'gameConfigVersion',COALESCE((SELECT version FROM game_configs WHERE state='PUBLISHED' ORDER BY published_at DESC LIMIT 1),'v2.0.0')) FROM users u LEFT JOIN player_stats ps ON ps.user_id=u.id LEFT JOIN LATERAL(SELECT COALESCE(sum(i.base_power),0)power,COALESCE(sum(i.base_guard),0)guard,COALESCE(sum(i.base_speed),0)speed,COALESCE(sum(i.base_tactics),0)tactics,jsonb_agg(jsonb_build_object('slot',lower(i.slot),'itemCode',i.code,'name',i.name,'rarity',i.rarity,'modifiers',jsonb_build_object('power',i.base_power,'guard',i.base_guard,'speed',i.base_speed,'tactics',i.base_tactics),'specialEffect',i.effect)) FILTER(WHERE i.id IS NOT NULL)items FROM loadouts l LEFT JOIN items i ON i.id IN(l.head_item_id,l.body_item_id,l.gadget_item_id) WHERE l.user_id=u.id)eq ON true LEFT JOIN LATERAL(SELECT COALESCE(sum(prep_points_earned),0)points FROM daily_task_progress WHERE user_id=u.id AND day=CURRENT_DATE)prep ON true WHERE u.id=$1`, id).Scan(&raw)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(raw)
}

func (s *Server) handleAdminInventory(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('id',inv.id,'itemCode',i.code,'name',i.name,'rarity',i.rarity,'slot',lower(i.slot),'acquiredAt',inv.acquired_at,'purchaseSource',CASE WHEN lt.reason='admin_grant' THEN 'GRANT' ELSE 'MARKETPLACE' END,'currency',NULL,'pricePaid',NULL,'equipped',(l.head_item_id=i.id OR l.body_item_id=i.id OR l.gadget_item_id=i.id)) FROM inventory inv JOIN items i ON i.id=inv.item_id LEFT JOIN loadouts l ON l.user_id=inv.user_id LEFT JOIN LATERAL(SELECT t.reason FROM ledger_transactions t WHERE t.metadata->>'item_id'=i.id::text AND t.metadata->>'user_id'=inv.user_id::text ORDER BY created_at DESC LIMIT 1)lt ON true WHERE inv.user_id=$1 ORDER BY inv.acquired_at DESC`, chi.URLParam(r, "id"))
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

func (s *Server) handleAdminGrant(w http.ResponseWriter, r *http.Request) {
	var req struct {
		GrantType string `json:"grantType"`
		Amount    int64  `json:"amount"`
		ItemCode  string `json:"itemCode"`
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
	if req.GrantType != "VOUCHER_COINS" && req.GrantType != "COSMETIC" && req.GrantType != "NON_CASH_ITEM" {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "CASH grants are forbidden")
		return
	}
	if req.GrantType == "VOUCHER_COINS" && req.Amount <= 0 {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "positive voucher amount required")
		return
	}
	if req.GrantType != "VOUCHER_COINS" && strings.TrimSpace(req.ItemCode) == "" {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "itemCode required")
		return
	}
	key, ok := requireIdempotencyKey(w, r)
	if !ok {
		return
	}
	id := chi.URLParam(r, "id")
	session := adminSessionFromContext(r.Context())
	hashBytes, _ := json.Marshal(req)
	tx, err := s.store.Pool().Begin(r.Context())
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	replay, err := reserveAdminIdempotency(r.Context(), tx, session.AdminID, key, s.admin.HashRequest(hashBytes))
	if err != nil {
		writeError(w, http.StatusConflict, CodeConflict, err.Error())
		return
	}
	if replay {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	metadata := map[string]any{"grantType": req.GrantType, "amount": req.Amount, "itemCode": req.ItemCode}
	if req.GrantType == "VOUCHER_COINS" {
		account, er := s.ledger.EnsureUserAccount(r.Context(), tx, id, ledger.CurrencyVoucher)
		if er == nil {
			_, er = s.ledger.Post(r.Context(), tx, "admin-grant:"+session.AdminID+":"+key, "admin_grant", map[string]any{"user_id": id, "admin_id": session.AdminID, "grant_type": req.GrantType}, []ledger.Entry{{AccountID: ledger.SystemSourceVoucherID, Amount: -req.Amount}, {AccountID: account, Amount: req.Amount}})
		}
		err = er
	} else {
		var itemID string
		err = tx.QueryRow(r.Context(), `SELECT id FROM items WHERE code=$1 AND active=true`, req.ItemCode).Scan(&itemID)
		if err == nil {
			_, err = tx.Exec(r.Context(), `INSERT INTO inventory(user_id,item_id)VALUES($1,$2)ON CONFLICT(user_id,item_id)DO NOTHING`, id, itemID)
		}
	}
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, "ADMIN_GRANT", "user", id, p, requestID(r), metadata)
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

func (s *Server) handleAdminCatalog(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('code',code,'name',name,'description',description,'rarity',rarity,'slot',lower(slot),'modifiers',jsonb_build_object('power',base_power,'guard',base_guard,'speed',base_speed,'tactics',base_tactics),'specialEffect',effect,'price',CASE allowed_currency WHEN 'VOUCHER' THEN price_voucher ELSE price_cash END,'allowedCurrency',allowed_currency,'enabled',active,'season',season,'state',content_state,'purchaseCount',(SELECT count(*) FROM inventory inv WHERE inv.item_id=items.id),'revenue',0) FROM items ORDER BY rarity,slot,name`)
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

func (s *Server) handleAdminRotations(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('id',r.id,'name',r.name,'state',r.state,'itemCodes',r.item_codes,'startsAt',r.starts_at,'endsAt',r.ends_at,'createdBy',COALESCE(c.display_name,'System'),'reviewedBy',rv.display_name,'publishedAt',r.published_at) FROM market_rotations r LEFT JOIN admin_accounts c ON c.id=r.created_by LEFT JOIN admin_accounts rv ON rv.id=r.reviewed_by ORDER BY r.starts_at DESC`)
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

func (s *Server) handleAdminCatalogUpdate(w http.ResponseWriter, r *http.Request) {
	body, ok := decodeRawJSON(w, r)
	if !ok {
		return
	}
	p := payloadFromRaw(body)
	if !requireReason(w, p) {
		return
	}
	code := chi.URLParam(r, "code")
	session := adminSessionFromContext(r.Context())
	var item struct {
		Name        string `json:"name"`
		Description string `json:"description"`
		Rarity      string `json:"rarity"`
		Slot        string `json:"slot"`
		Modifiers   struct {
			Power   int `json:"power"`
			Guard   int `json:"guard"`
			Speed   int `json:"speed"`
			Tactics int `json:"tactics"`
		} `json:"modifiers"`
		SpecialEffect   *string `json:"specialEffect"`
		Price           int     `json:"price"`
		AllowedCurrency string  `json:"allowedCurrency"`
		Enabled         bool    `json:"enabled"`
		Season          string  `json:"season"`
		State           string  `json:"state"`
	}
	raw, _ := json.Marshal(body)
	_ = json.Unmarshal(raw, &item)
	tx, err := s.store.Pool().Begin(r.Context())
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var state string
	var oldName string
	var oldPrice, op, og, os, ot int
	err = tx.QueryRow(r.Context(), `SELECT content_state,name,CASE allowed_currency WHEN 'VOUCHER' THEN price_voucher ELSE price_cash END,base_power,base_guard,base_speed,base_tactics FROM items WHERE code=$1 FOR UPDATE`, code).Scan(&state, &oldName, &oldPrice, &op, &og, &os, &ot)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	if state == "ACTIVE" && (item.Name != oldName || item.Price != oldPrice || item.Modifiers.Power != op || item.Modifiers.Guard != og || item.Modifiers.Speed != os || item.Modifiers.Tactics != ot) {
		writeError(w, http.StatusConflict, CodeConflict, "ACTIVE balance fields are immutable; create a versioned code")
		return
	}
	_, err = tx.Exec(r.Context(), `UPDATE items SET name=$2,description=$3,rarity=$4,slot=upper($5),base_power=$6,base_guard=$7,base_speed=$8,base_tactics=$9,effect=$10,price_cash=CASE WHEN $11='CASH' THEN $12 ELSE price_cash END,price_voucher=CASE WHEN $11='VOUCHER' THEN $12 ELSE price_voucher END,allowed_currency=$11,active=$13,season=$14,content_state=$15 WHERE code=$1`, code, item.Name, item.Description, item.Rarity, item.Slot, item.Modifiers.Power, item.Modifiers.Guard, item.Modifiers.Speed, item.Modifiers.Tactics, item.SpecialEffect, item.AllowedCurrency, item.Price, item.Enabled, item.Season, item.State)
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, "ADMIN_CHANGE_ITEM", "item", code, p, requestID(r), nil)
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

func (s *Server) handleAdminRotationPublish(w http.ResponseWriter, r *http.Request) {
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
	tag, err := tx.Exec(r.Context(), `UPDATE market_rotations SET state='SCHEDULED',reviewed_by=$2,published_at=now() WHERE id=$1 AND state IN('DRAFT','REVIEW','SCHEDULED')`, id, session.AdminID)
	if err == nil && tag.RowsAffected() == 0 {
		writeError(w, http.StatusConflict, CodeConflict, "rotation cannot be published from current state")
		return
	}
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, "ADMIN_PUBLISH_ROTATION", "rotation", id, p, requestID(r), nil)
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

func (s *Server) handleAdminMissions(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('code',key,'title',title,'description',description,'trigger',trigger,'target',target,'rewardType',reward_type,'rewardAmount',reward_amount,'startsAt',starts_at,'endsAt',ends_at,'maxCompletionsPerUser',max_completions_per_user,'enabled',enabled) FROM daily_tasks ORDER BY key`)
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

func (s *Server) handleAdminMissionMetrics(w http.ResponseWriter, r *http.Request) {
	var completions, rewards, users int64
	_ = s.store.Pool().QueryRow(r.Context(), `SELECT count(*) FILTER(WHERE completed_at IS NOT NULL),COALESCE(sum(prep_points_earned),0),count(DISTINCT user_id) FROM daily_task_progress WHERE day=CURRENT_DATE`).Scan(&completions, &rewards, &users)
	writeJSON(w, http.StatusOK, map[string]any{"completionRatePct": 0, "avgTasksPerUser": func() float64 {
		if users == 0 {
			return 0
		}
		return float64(completions) / float64(users)
	}(), "rewardsIssuedToday": rewards, "suspiciousFarmingFlags": 0, "prepDistribution": []any{}, "dailyPrepCap": 10, "maxEffectiveCombatBoostPct": 10})
}

func (s *Server) handleAdminMissionUpdate(w http.ResponseWriter, r *http.Request) {
	body, ok := decodeRawJSON(w, r)
	if !ok {
		return
	}
	p := payloadFromRaw(body)
	if !requireReason(w, p) {
		return
	}
	code := chi.URLParam(r, "code")
	raw, _ := json.Marshal(body)
	var m struct {
		Title, Description, Trigger, RewardType, StartsAt, EndsAt string
		Target, RewardAmount, MaxCompletionsPerUser               int
		Enabled                                                   bool
	}
	_ = json.Unmarshal(raw, &m)
	if m.RewardType == "PREP_POINTS" && m.RewardAmount > 10 {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "PREP_POINTS reward exceeds MAX_DAILY_PREP")
		return
	}
	session := adminSessionFromContext(r.Context())
	tx, err := s.store.Pool().Begin(r.Context())
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	_, err = tx.Exec(r.Context(), `INSERT INTO daily_tasks(key,title,description,trigger,target,reward_type,reward_amount,starts_at,ends_at,max_completions_per_user,enabled)VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)ON CONFLICT(key)DO UPDATE SET title=EXCLUDED.title,description=EXCLUDED.description,trigger=EXCLUDED.trigger,target=EXCLUDED.target,reward_type=EXCLUDED.reward_type,reward_amount=EXCLUDED.reward_amount,starts_at=EXCLUDED.starts_at,ends_at=EXCLUDED.ends_at,max_completions_per_user=EXCLUDED.max_completions_per_user,enabled=EXCLUDED.enabled`, code, m.Title, m.Description, m.Trigger, m.Target, m.RewardType, m.RewardAmount, m.StartsAt, m.EndsAt, m.MaxCompletionsPerUser, m.Enabled)
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, "ADMIN_SAVE_MISSION", "mission", code, p, requestID(r), nil)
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
