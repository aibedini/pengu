package httpapi

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	"pengu/internal/store"
)

// handleAdminRiskFlags implements GET /admin/v1/risk/flags?open=1: the
// tank-watch flags raised after each night (newest first).
func (s *Server) handleAdminRiskFlags(w http.ResponseWriter, r *http.Request) {
	flags, err := s.store.ListRiskFlags(r.Context(), r.URL.Query().Get("open") == "1", queryInt(r, "limit", 200, 1, 1000))
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, flags)
}

// handleAdminRiskFlagResolve implements POST /admin/v1/risk/flags/{id}/resolve
// {resolution: CLEARED|ACTIONED, reason, reference}. Audited.
func (s *Server) handleAdminRiskFlagResolve(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Resolution string `json:"resolution"`
		Reason     string `json:"reason"`
		Reference  string `json:"reference"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	p := sensitivePayload{req.Reason, req.Reference}
	if req.Resolution != "CLEARED" && req.Resolution != "ACTIONED" {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "resolution must be CLEARED or ACTIONED")
		return
	}
	if !requireReason(w, p) {
		return
	}
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeError(w, http.StatusNotFound, CodeNotFound, "flag not found")
		return
	}
	session := adminSessionFromContext(r.Context())
	tx, err := s.store.Pool().Begin(r.Context())
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	defer tx.Rollback(r.Context()) //nolint:errcheck
	userID, err := s.store.ResolveRiskFlag(r.Context(), tx, id, session.AdminID, req.Resolution)
	if errors.Is(err, store.ErrFlagResolved) {
		writeError(w, http.StatusConflict, CodeConflict, "flag is not open")
		return
	}
	if err == nil {
		err = auditAdmin(r.Context(), tx, session.AdminID, "RISK_FLAG_RESOLVE", "user", userID, p, requestID(r),
			map[string]any{"flagId": id, "resolution": req.Resolution})
	}
	if err == nil {
		err = tx.Commit(r.Context())
	}
	if err != nil {
		s.writeAdminDBError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
