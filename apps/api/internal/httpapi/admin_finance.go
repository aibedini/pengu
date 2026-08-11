package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"pengu/internal/ledger"
)

func (s *Server) handleAdminFinanceDashboard(w http.ResponseWriter, r *http.Request) {
	var cash, voucher, deposits, wr, wc, fees, market, locks, volume int64
	err := s.store.Pool().QueryRow(r.Context(), `SELECT COALESCE(sum(e.amount)FILTER(WHERE a.user_id IS NOT NULL AND a.currency='CASH_COINS'),0),COALESCE(sum(e.amount)FILTER(WHERE a.user_id IS NOT NULL AND a.currency='VOUCHER_COINS'),0),COALESCE((SELECT sum(amount_usdt)::bigint FROM deposits WHERE status='CREDITED' AND credited_at::date=CURRENT_DATE),0),COALESCE((SELECT sum(amount_coins) FROM withdrawals WHERE status IN('REQUESTED','PENDING_REVIEW')),0),COALESCE((SELECT sum(amount_coins) FROM withdrawals WHERE status='CONFIRMED'),0),COALESCE((SELECT sum(fee_usdt)::bigint FROM withdrawals WHERE status IN('CONFIRMED','BROADCAST')),0),COALESCE((SELECT -sum(e2.amount) FROM ledger_entries e2 JOIN ledger_transactions t2 ON t2.id=e2.transaction_id JOIN ledger_accounts a2 ON a2.id=e2.account_id WHERE t2.reason='market_purchase' AND a2.user_id IS NOT NULL AND e2.amount<0),0),COALESCE((SELECT count(*) FROM ledger_transactions WHERE reason='fight_stake'),0),COALESCE((SELECT sum(abs(e3.amount))/2 FROM ledger_entries e3 JOIN ledger_transactions t3 ON t3.id=e3.transaction_id WHERE t3.reason='fight_settlement'),0) FROM ledger_entries e JOIN ledger_accounts a ON a.id=e.account_id`).Scan(&cash, &voucher, &deposits, &wr, &wc, &fees, &market, &locks, &volume)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	var imbalance int64
	_ = s.store.Pool().QueryRow(r.Context(), `SELECT COALESCE(sum(amount),0) FROM ledger_entries`).Scan(&imbalance)
	writeJSON(w, http.StatusOK, map[string]any{"totalUserCashLiability": cash, "voucherSupply": voucher, "confirmedDepositsToday": deposits, "withdrawalsRequested": wr, "withdrawalsConfirmed": wc, "withdrawalFeesCollected": fees, "marketplaceSpend": market, "fightLocks": locks, "fightSettlementVolume": volume, "reconciliationBalanced": imbalance == 0})
}

func (s *Server) handleAdminLedger(w http.ResponseWriter, r *http.Request) {
	page, pageSize := queryInt(r, "page", 1, 1, 1000000), queryInt(r, "pageSize", 50, 1, 200)
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	var total int
	_ = s.store.Pool().QueryRow(r.Context(), `SELECT count(*) FROM ledger_transactions WHERE $1='' OR id::text ILIKE '%'||$1||'%' OR reason ILIKE '%'||$1||'%' OR COALESCE(metadata->>'reference_id','') ILIKE '%'||$1||'%'`, q).Scan(&total)
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('id',t.id,'createdAt',t.created_at,'debitAccount',COALESCE(neg.account,''),'creditAccount',COALESCE(pos.account,''),'amount',COALESCE(pos.amount,0),'currency',CASE COALESCE(pos.currency,neg.currency) WHEN 'CASH_COINS'THEN'CASH'ELSE'VOUCHER'END,'reason',t.reason,'referenceType',t.metadata->>'reference_type','referenceId',t.metadata->>'reference_id','idempotencyKey',t.idempotency_key) FROM ledger_transactions t LEFT JOIN LATERAL(SELECT COALESCE(a.system_label,a.user_id::text)account,-e.amount amount,a.currency FROM ledger_entries e JOIN ledger_accounts a ON a.id=e.account_id WHERE e.transaction_id=t.id AND e.amount<0 ORDER BY abs(e.amount)DESC LIMIT 1)neg ON true LEFT JOIN LATERAL(SELECT COALESCE(a.system_label,a.user_id::text)account,e.amount,a.currency FROM ledger_entries e JOIN ledger_accounts a ON a.id=e.account_id WHERE e.transaction_id=t.id AND e.amount>0 ORDER BY e.amount DESC LIMIT 1)pos ON true WHERE $1='' OR t.id::text ILIKE '%'||$1||'%' OR t.reason ILIKE '%'||$1||'%' OR COALESCE(t.metadata->>'reference_id','') ILIKE '%'||$1||'%' ORDER BY t.created_at DESC LIMIT $2 OFFSET $3`, q, pageSize, (page-1)*pageSize)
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

func (s *Server) handleAdminDeposits(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('id',d.id,'userId',d.user_id,'username',u.username,'createdAt',d.created_at,'amount',COALESCE(d.amount_usdt,0),'token',d.token,'network',d.network,'status',CASE d.status WHEN'PENDING'THEN'DETECTED'WHEN'CONFIRMING'THEN'VERIFYING'ELSE d.status END,'txHash',d.tx_hash,'sender',COALESCE(d.sender,''),'recipient',COALESCE(d.recipient,''),'confirmations',d.confirmations,'requiredConfirmations',d.required_confirmations,'creditedLedgerTxId',d.credited_ledger_tx_id,'flags',d.flags) FROM deposits d JOIN users u ON u.id=d.user_id ORDER BY d.created_at DESC LIMIT 1000`)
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

func (s *Server) handleAdminLedgerAdjustment(w http.ResponseWriter, r *http.Request) {
	var req struct {
		DebitAccount  string `json:"debitAccount"`
		CreditAccount string `json:"creditAccount"`
		Amount        int64  `json:"amount"`
		Reason        string `json:"reason"`
		Reference     string `json:"reference"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	p := sensitivePayload{req.Reason, req.Reference}
	if !requireReason(w, p) || req.Amount <= 0 {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "positive amount required")
		return
	}
	if req.Amount >= s.cfg.AdminTwoManThreshold {
		if req.Reference == "" || !s.validSecondFinanceApprover(r, adminSessionFromContext(r.Context()).AdminID) {
			writeError(w, http.StatusConflict, CodeConflict, "large adjustment requires reference and independent recent second approval")
			return
		}
	}
	key, ok := requireIdempotencyKey(w, r)
	if !ok {
		return
	}
	session := adminSessionFromContext(r.Context())
	raw, _ := json.Marshal(req)
	tx, err := s.store.Pool().Begin(r.Context())
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	replay, err := reserveAdminIdempotency(r.Context(), tx, session.AdminID, key, s.admin.HashRequest(raw))
	if err != nil {
		writeError(w, http.StatusConflict, CodeConflict, err.Error())
		return
	}
	if replay {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	txn, err := s.ledger.Post(r.Context(), tx, "admin-adjustment:"+session.AdminID+":"+key, "ADMIN_ADJUSTMENT", map[string]any{"admin_id": session.AdminID, "reference_type": "adjustment", "reference_id": req.Reference}, []ledger.Entry{{AccountID: req.DebitAccount, Amount: -req.Amount}, {AccountID: req.CreditAccount, Amount: req.Amount}})
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, "ADMIN_LEDGER_ADJUSTMENT", "ledger", txn.ID, p, requestID(r), map[string]any{"amount": req.Amount, "debitAccount": req.DebitAccount, "creditAccount": req.CreditAccount})
	}
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"id": txn.ID, "createdAt": txn.CreatedAt, "debitAccount": req.DebitAccount, "creditAccount": req.CreditAccount, "amount": req.Amount, "currency": "CASH", "reason": "ADMIN_ADJUSTMENT", "referenceType": "adjustment", "referenceId": req.Reference, "idempotencyKey": txn.IdempotencyKey})
}

func (s *Server) validSecondFinanceApprover(r *http.Request, requester string) bool {
	handle := strings.TrimSpace(r.Header.Get("X-Second-Approver-Handle"))
	if handle == "" {
		return false
	}
	var id string
	var at time.Time
	err := s.store.Pool().QueryRow(r.Context(), `SELECT a.id,max(s.step_up_at) FROM admin_accounts a JOIN admin_auth_sessions s ON s.admin_id=a.id AND s.revoked_at IS NULL AND s.expires_at>now() WHERE a.handle=$1 AND a.status='ACTIVE' AND a.role IN('SUPER_ADMIN','FINANCE_ADMIN') GROUP BY a.id`, handle).Scan(&id, &at)
	return err == nil && id != requester && time.Since(at) <= s.cfg.AdminStepUpTTL
}

func (s *Server) handleAdminWithdrawals(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('id',wd.id,'userId',wd.user_id,'username',u.username,'requestedAt',wd.created_at,'amount',wd.amount_coins,'fee',wd.fee_usdt,'netAmount',GREATEST(wd.amount_coins-wd.fee_usdt::bigint,0),'walletAddress',COALESCE(wd.wallet_address,w.address,''),'accountAgeDays',extract(day from now()-u.created_at)::int,'depositTotal',COALESCE((SELECT sum(amount_usdt)FROM deposits WHERE user_id=u.id AND status='CREDITED'),0),'winLossNet',COALESCE((SELECT sum(coins_delta)FROM fight_players WHERE user_id=u.id),0),'riskScore',COALESCE(ra.risk_score,0),'status',wd.status,'approvals',COALESCE((SELECT jsonb_agg(jsonb_build_object('adminName',a.display_name,'at',wa.approved_at)ORDER BY wa.approved_at)FROM withdrawal_approvals wa JOIN admin_accounts a ON a.id=wa.admin_id WHERE wa.withdrawal_id=wd.id),'[]'::jsonb),'requiredApprovals',CASE WHEN wd.amount_coins>=$1 THEN 2 ELSE 1 END) FROM withdrawals wd JOIN users u ON u.id=wd.user_id LEFT JOIN wallets w ON w.user_id=u.id LEFT JOIN admin_risk_actions ra ON ra.user_id=u.id ORDER BY wd.created_at DESC LIMIT 1000`, s.cfg.AdminWithdrawalThreshold)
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

func (s *Server) handleAdminWithdrawalApprove(w http.ResponseWriter, r *http.Request) {
	var p sensitivePayload
	if !decodeJSON(w, r, &p) || !requireReason(w, p) {
		return
	}
	key, ok := requireIdempotencyKey(w, r)
	if !ok {
		return
	}
	id := chi.URLParam(r, "id")
	session := adminSessionFromContext(r.Context())
	raw, _ := json.Marshal(p)
	tx, err := s.store.Pool().Begin(r.Context())
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	replay, err := reserveAdminIdempotency(r.Context(), tx, session.AdminID, key, s.admin.HashRequest(raw))
	if err != nil {
		writeError(w, http.StatusConflict, CodeConflict, err.Error())
		return
	}
	if replay {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	var amount int64
	var status string
	if err = tx.QueryRow(r.Context(), `SELECT amount_coins,status FROM withdrawals WHERE id=$1 FOR UPDATE`, id).Scan(&amount, &status); err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	if status != "REQUESTED" && status != "PENDING_REVIEW" {
		writeError(w, http.StatusConflict, CodeConflict, "withdrawal cannot be approved from current state")
		return
	}
	tag, err := tx.Exec(r.Context(), `INSERT INTO withdrawal_approvals(withdrawal_id,admin_id)VALUES($1,$2)ON CONFLICT DO NOTHING`, id, session.AdminID)
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusConflict, CodeConflict, "duplicate approval by same admin")
		return
	}
	var approvals int
	_ = tx.QueryRow(r.Context(), `SELECT count(*) FROM withdrawal_approvals WHERE withdrawal_id=$1`, id).Scan(&approvals)
	required := 1
	if amount >= s.cfg.AdminWithdrawalThreshold {
		required = 2
	}
	next := "PENDING_REVIEW"
	if approvals >= required {
		next = "APPROVED"
	}
	_, err = tx.Exec(r.Context(), `UPDATE withdrawals SET status=$2,decided_by=CASE WHEN $2='APPROVED'THEN$3::uuid ELSE decided_by END,decided_at=CASE WHEN $2='APPROVED'THEN now()ELSE decided_at END WHERE id=$1`, id, next, session.AdminID)
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, "ADMIN_APPROVE_WITHDRAWAL", "withdrawal", id, p, requestID(r), map[string]any{"approvalCount": approvals, "requiredApprovals": required, "status": next})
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

func (s *Server) handleAdminWithdrawalReject(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ReasonCode string `json:"reasonCode"`
		Reason     string `json:"reason"`
		Reference  string `json:"reference"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	p := sensitivePayload{"[" + req.ReasonCode + "] " + req.Reason, req.Reference}
	valid := map[string]bool{"INVALID_ADDRESS": true, "RISK_REVIEW": true, "ACCOUNT_RESTRICTED": true, "DUPLICATE_REQUEST": true, "COMPLIANCE_REVIEW": true}
	if !valid[req.ReasonCode] || !requireReason(w, p) {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "invalid rejection reason")
		return
	}
	key, ok := requireIdempotencyKey(w, r)
	if !ok {
		return
	}
	id := chi.URLParam(r, "id")
	session := adminSessionFromContext(r.Context())
	raw, _ := json.Marshal(req)
	tx, err := s.store.Pool().Begin(r.Context())
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	replay, err := reserveAdminIdempotency(r.Context(), tx, session.AdminID, key, s.admin.HashRequest(raw))
	if err != nil {
		writeError(w, http.StatusConflict, CodeConflict, err.Error())
		return
	}
	if replay {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	var userID, status string
	var amount int64
	var hasReserve bool
	if err = tx.QueryRow(r.Context(), `SELECT user_id,status,amount_coins,reserved_ledger_tx_id IS NOT NULL FROM withdrawals WHERE id=$1 FOR UPDATE`, id).Scan(&userID, &status, &amount, &hasReserve); err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	if status != "REQUESTED" && status != "PENDING_REVIEW" {
		writeError(w, http.StatusConflict, CodeConflict, "withdrawal cannot be rejected from current state")
		return
	}
	if !hasReserve {
		writeError(w, http.StatusConflict, CodeConflict, "withdrawal has no active ledger reserve to release")
		return
	}
	account, err := s.ledger.EnsureUserAccount(r.Context(), tx, userID, ledger.CurrencyCash)
	if err == nil {
		txn, postErr := s.ledger.Post(r.Context(), tx, "admin-withdrawal-reject:"+id, "withdrawal_release", map[string]any{"withdrawal_id": id, "user_id": userID}, []ledger.Entry{{AccountID: ledger.SystemEscrowCashID, Amount: -amount}, {AccountID: account, Amount: amount}})
		if postErr == nil {
			_, err = tx.Exec(r.Context(), `UPDATE withdrawals SET status='REJECTED',decided_by=$2,decided_at=now(),reject_reason_code=$3,reject_reason=$4,release_ledger_tx_id=$5 WHERE id=$1`, id, session.AdminID, req.ReasonCode, req.Reason, txn.ID)
		} else {
			err = postErr
		}
	}
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, "ADMIN_REJECT_WITHDRAWAL", "withdrawal", id, p, requestID(r), map[string]any{"amount": amount})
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
