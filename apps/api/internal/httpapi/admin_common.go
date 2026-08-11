package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
)

type sensitivePayload struct {
	Reason    string `json:"reason"`
	Reference string `json:"reference"`
}

func (p sensitivePayload) validate() error {
	p.Reason = strings.TrimSpace(p.Reason)
	if len(p.Reason) < 3 || len(p.Reason) > 2000 {
		return errors.New("reason must be 3-2000 characters")
	}
	if len(p.Reference) > 500 {
		return errors.New("reference too long")
	}
	return nil
}

func queryInt(r *http.Request, key string, fallback, min, max int) int {
	v, err := strconv.Atoi(r.URL.Query().Get(key))
	if err != nil {
		return fallback
	}
	if v < min {
		return min
	}
	if v > max {
		return max
	}
	return v
}

func nullableString(value string) any {
	if strings.TrimSpace(value) == "" {
		return nil
	}
	return strings.TrimSpace(value)
}

func (s *Server) writeAdminDBError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		writeError(w, http.StatusNotFound, CodeNotFound, "resource not found")
	default:
		writeError(w, http.StatusInternalServerError, CodeInternal, "admin operation failed")
	}
}

func auditAdmin(ctx context.Context, tx pgx.Tx, adminID, action, targetType, targetID string, payload sensitivePayload, requestID string, metadata any) error {
	if err := payload.validate(); err != nil {
		return err
	}
	if metadata == nil {
		metadata = map[string]any{}
	}
	_, err := tx.Exec(ctx, `INSERT INTO admin_audit_events
		(admin_id,action,target_type,target_id,reason,reference,request_id,metadata)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, adminID, action, targetType, targetID,
		strings.TrimSpace(payload.Reason), nullableString(payload.Reference), requestID, metadata)
	return err
}

func decodeRawJSON(w http.ResponseWriter, r *http.Request) (map[string]json.RawMessage, bool) {
	var body map[string]json.RawMessage
	if !decodeJSON(w, r, &body) {
		return nil, false
	}
	return body, true
}

func rawString(body map[string]json.RawMessage, key string) string {
	var value string
	_ = json.Unmarshal(body[key], &value)
	return value
}

func rawInt64(body map[string]json.RawMessage, key string) int64 {
	var value int64
	_ = json.Unmarshal(body[key], &value)
	return value
}

func payloadFromRaw(body map[string]json.RawMessage) sensitivePayload {
	return sensitivePayload{Reason: rawString(body, "reason"), Reference: rawString(body, "reference")}
}

func requireReason(w http.ResponseWriter, payload sensitivePayload) bool {
	if err := payload.validate(); err != nil {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, err.Error())
		return false
	}
	return true
}

func scanJSONRows(rows pgx.Rows) ([]json.RawMessage, error) {
	defer rows.Close()
	out := []json.RawMessage{}
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		out = append(out, json.RawMessage(raw))
	}
	return out, rows.Err()
}

func mustJSON(value any) json.RawMessage {
	raw, err := json.Marshal(value)
	if err != nil {
		panic(fmt.Sprintf("marshal response: %v", err))
	}
	return raw
}

func reserveAdminIdempotency(ctx context.Context, tx pgx.Tx, adminID, key, requestHash string) (bool, error) {
	var stored string
	err := tx.QueryRow(ctx, `INSERT INTO admin_idempotency(admin_id,idempotency_key,request_hash)
		VALUES($1,$2,$3) ON CONFLICT DO NOTHING
		RETURNING request_hash`, adminID, key, requestHash).Scan(&stored)
	if err == nil {
		return false, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return false, err
	}
	if err = tx.QueryRow(ctx, `SELECT request_hash FROM admin_idempotency WHERE admin_id=$1 AND idempotency_key=$2`, adminID, key).Scan(&stored); err != nil {
		return false, err
	}
	if stored != requestHash {
		return false, errors.New("idempotency key reused with different payload")
	}
	return true, nil
}
