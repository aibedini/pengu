package httpapi

import (
	"encoding/json"
	"log"
	"net/http"
)

// Error is the JSON error shape from packages/contracts/openapi.yaml
// (components/schemas/Error): {"code": string, "message": string}.
type Error struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

// Error codes returned by the API.
const (
	CodeInvalidRequest         = "INVALID_REQUEST"
	CodeUnauthorized           = "UNAUTHORIZED"
	CodeForbidden              = "FORBIDDEN"
	CodeNotFound               = "NOT_FOUND"
	CodeConflict               = "CONFLICT"
	CodeUsernameTaken          = "USERNAME_TAKEN"
	CodeRateLimited            = "RATE_LIMITED"
	CodeLoadoutLocked          = "LOADOUT_LOCKED"
	CodeInvalidReferral        = "INVALID_REFERRAL"
	CodeAlreadyActive          = "ALREADY_ACTIVE"
	CodeDepositAlreadyCredited = "DEPOSIT_ALREADY_CREDITED"
	CodeInvalidDeposit         = "INVALID_DEPOSIT"
	CodeChainUnavailable       = "CHAIN_VERIFICATION_UNAVAILABLE"
	CodeInsufficientFunds      = "INSUFFICIENT_FUNDS"
	CodeItemNotInCatalog       = "ITEM_NOT_IN_CATALOG"
	CodeAlreadyOwned           = "ALREADY_OWNED"
	CodeTaskAlreadyCompleted   = "TASK_ALREADY_COMPLETED"
	CodeInternal               = "INTERNAL"
	CodeAccountBanned          = "ACCOUNT_BANNED"
	CodeMuted                  = "MUTED"
)

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("httpapi: encode response: %v", err)
	}
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, Error{Code: code, Message: message})
}

// decodeJSON decodes a JSON request body, rejecting unknown fields.
func decodeJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "invalid JSON body: "+err.Error())
		return false
	}
	if dec.More() {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "body must contain a single JSON value")
		return false
	}
	return true
}

// requireIdempotencyKey validates the contract's Idempotency-Key header
// (required, 8-128 chars) for state-changing endpoints. On failure it
// writes a 400 and returns false.
func requireIdempotencyKey(w http.ResponseWriter, r *http.Request) (string, bool) {
	key := r.Header.Get("Idempotency-Key")
	if n := len(key); n < 8 || n > 128 {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "Idempotency-Key header required (8-128 chars)")
		return "", false
	}
	return key, true
}
