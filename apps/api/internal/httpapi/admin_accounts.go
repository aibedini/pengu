package httpapi

import (
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	adminsvc "pengu/internal/admin"
)

func (s *Server) handleAdminAccounts(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Pool().Query(r.Context(), `SELECT jsonb_build_object('adminId',a.id,'displayName',a.display_name,'handle',a.handle,'role',a.role,'status',a.status,'passkeyEnrolled',EXISTS(SELECT 1 FROM admin_webauthn_credentials c WHERE c.admin_id=a.id),'passkeyCount',(SELECT count(*) FROM admin_webauthn_credentials c WHERE c.admin_id=a.id),'lastActiveAt',a.last_active_at,'createdAt',a.created_at,'activeSessions',(SELECT count(*) FROM admin_auth_sessions s WHERE s.admin_id=a.id AND s.revoked_at IS NULL AND s.expires_at>now()),'createdBy',COALESCE(ca.display_name,'System')) FROM admin_accounts a LEFT JOIN admin_accounts ca ON ca.id=a.created_by ORDER BY a.created_at`)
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

func validAdminRole(role string) bool {
	switch role {
	case adminsvc.RoleSuperAdmin, adminsvc.RoleOperationsAdmin, adminsvc.RoleFinanceAdmin, adminsvc.RoleRiskAdmin, adminsvc.RoleContentAdmin, adminsvc.RoleReadOnly,
		adminsvc.RoleGameMaster, adminsvc.RoleSupport, adminsvc.RoleModerator:
		return true
	}
	return false
}

func (s *Server) handleAdminProvision(w http.ResponseWriter, r *http.Request) {
	var req struct {
		DisplayName string `json:"displayName"`
		Handle      string `json:"handle"`
		Role        string `json:"role"`
		Reason      string `json:"reason"`
		Reference   string `json:"reference"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	p := sensitivePayload{req.Reason, req.Reference}
	req.DisplayName = strings.TrimSpace(req.DisplayName)
	req.Handle = strings.TrimSpace(req.Handle)
	if !requireReason(w, p) || len(req.DisplayName) < 2 || len(req.Handle) < 3 || !validAdminRole(req.Role) {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "invalid admin account fields")
		return
	}
	session := adminSessionFromContext(r.Context())
	if req.Role == adminsvc.RoleSuperAdmin {
		writeError(w, http.StatusConflict, CodeConflict, "create as a non-super role, then use dual-approved role change")
		return
	}
	token, err := adminsvc.GenerateOpaqueToken()
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	tx, err := s.store.Pool().Begin(r.Context())
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var id string
	err = tx.QueryRow(r.Context(), `INSERT INTO admin_accounts(display_name,handle,role,status,enrollment_hash,enrollment_expires_at,created_by)VALUES($1,$2,$3,'INVITED',$4,now()+interval '48 hours',$5)RETURNING id`, req.DisplayName, req.Handle, req.Role, s.admin.HashOpaque(token), session.AdminID).Scan(&id)
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, "ADMIN_PROVISION", "admin", id, p, requestID(r), map[string]any{"role": req.Role})
	}
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	if err = tx.Commit(r.Context()); err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"adminId": id, "status": "INVITED", "enrollmentToken": token, "enrollmentExpiresAt": time.Now().Add(48 * time.Hour)})
}

func (s *Server) handleAdminRoleChange(w http.ResponseWriter, r *http.Request) {
	var req struct {
		NewRole              string `json:"newRole"`
		SecondApproverHandle string `json:"secondApproverHandle"`
		Reason               string `json:"reason"`
		Reference            string `json:"reference"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	p := sensitivePayload{req.Reason, req.Reference}
	if !requireReason(w, p) || !validAdminRole(req.NewRole) {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "invalid role")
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
	var oldRole string
	if err = tx.QueryRow(r.Context(), `SELECT role FROM admin_accounts WHERE id=$1 FOR UPDATE`, id).Scan(&oldRole); err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	needsTwo := oldRole == adminsvc.RoleSuperAdmin || req.NewRole == adminsvc.RoleSuperAdmin
	if needsTwo {
		var approverID string
		var stepUp time.Time
		err = tx.QueryRow(r.Context(), `SELECT a.id,max(s.step_up_at) FROM admin_accounts a JOIN admin_auth_sessions s ON s.admin_id=a.id AND s.revoked_at IS NULL AND s.expires_at>now() WHERE a.handle=$1 AND a.status='ACTIVE' AND a.role='SUPER_ADMIN' GROUP BY a.id`, strings.TrimSpace(req.SecondApproverHandle)).Scan(&approverID, &stepUp)
		if err != nil || approverID == session.AdminID || time.Since(stepUp) > s.cfg.AdminStepUpTTL {
			writeError(w, http.StatusConflict, CodeConflict, "independent recently-authenticated SUPER_ADMIN approval required")
			return
		}
	}
	if oldRole == adminsvc.RoleSuperAdmin && req.NewRole != adminsvc.RoleSuperAdmin {
		var count int
		if err = tx.QueryRow(r.Context(), `SELECT count(*) FROM admin_accounts WHERE role='SUPER_ADMIN' AND status='ACTIVE'`).Scan(&count); err != nil {
			s.writeAdminDBError(w, err)
			return
		}
		if count <= 1 {
			writeError(w, http.StatusConflict, CodeConflict, "cannot demote the last active SUPER_ADMIN")
			return
		}
	}
	_, err = tx.Exec(r.Context(), `UPDATE admin_accounts SET role=$2 WHERE id=$1`, id, req.NewRole)
	if err == nil {
		_, err = tx.Exec(r.Context(), `UPDATE admin_auth_sessions SET revoked_at=now() WHERE admin_id=$1`, id)
	}
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, "ADMIN_CHANGE_ROLE", "admin", id, p, requestID(r), map[string]any{"oldRole": oldRole, "newRole": req.NewRole, "secondApproverHandle": nullableString(req.SecondApproverHandle)})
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

func (s *Server) handleAdminDeactivate(w http.ResponseWriter, r *http.Request) {
	s.changeAdminStatus(w, r, "DISABLED", "ADMIN_DEACTIVATE")
}
func (s *Server) handleAdminReactivate(w http.ResponseWriter, r *http.Request) {
	s.changeAdminStatus(w, r, "ACTIVE", "ADMIN_REACTIVATE")
}
func (s *Server) changeAdminStatus(w http.ResponseWriter, r *http.Request, status, action string) {
	var p sensitivePayload
	if !decodeJSON(w, r, &p) || !requireReason(w, p) {
		return
	}
	id := chi.URLParam(r, "id")
	session := adminSessionFromContext(r.Context())
	if id == session.AdminID && status == "DISABLED" {
		writeError(w, http.StatusConflict, CodeConflict, "cannot deactivate current admin session")
		return
	}
	tx, err := s.store.Pool().Begin(r.Context())
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	var role, old string
	if err = tx.QueryRow(r.Context(), `SELECT role,status FROM admin_accounts WHERE id=$1 FOR UPDATE`, id).Scan(&role, &old); err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	if status == "ACTIVE" && old != "DISABLED" {
		writeError(w, http.StatusConflict, CodeConflict, "only DISABLED accounts can be reactivated")
		return
	}
	if status == "DISABLED" && role == adminsvc.RoleSuperAdmin {
		var count int
		_ = tx.QueryRow(r.Context(), `SELECT count(*) FROM admin_accounts WHERE role='SUPER_ADMIN' AND status='ACTIVE'`).Scan(&count)
		if count <= 1 {
			writeError(w, http.StatusConflict, CodeConflict, "cannot deactivate the last active SUPER_ADMIN")
			return
		}
	}
	_, err = tx.Exec(r.Context(), `UPDATE admin_accounts SET status=$2 WHERE id=$1`, id, status)
	if err == nil && status == "DISABLED" {
		_, err = tx.Exec(r.Context(), `UPDATE admin_auth_sessions SET revoked_at=now() WHERE admin_id=$1 AND revoked_at IS NULL`, id)
	}
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, action, "admin", id, p, requestID(r), map[string]any{"from": old, "to": status})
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

func (s *Server) handleAdminRevokeSessions(w http.ResponseWriter, r *http.Request) {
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
	tag, err := tx.Exec(r.Context(), `UPDATE admin_auth_sessions SET revoked_at=now() WHERE admin_id=$1 AND revoked_at IS NULL`, id)
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, "ADMIN_REVOKE_SESSIONS", "admin", id, p, requestID(r), map[string]any{"revoked": tag.RowsAffected()})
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
