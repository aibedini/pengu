package httpapi_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	adminsvc "pengu/internal/admin"
	"pengu/internal/config"
	"pengu/internal/httpapi"
	"pengu/internal/store"
)

func adminTestConfig() config.Config {
	return config.Config{AppEnv: "development", MaxActivePlayers: 1000, AdminSessionSecret: "test-admin-secret", AdminSessionTTL: 30 * time.Minute, AdminStepUpTTL: 5 * time.Minute, AdminRPID: "localhost", AdminRPOrigins: []string{"http://localhost:3001"}}
}

func provisionAdminSession(t *testing.T, role string) (http.Handler, string) {
	t.Helper()
	return provisionAdminSessionOn(t, newTestStore(t), role)
}

func provisionAdminSessionOn(t *testing.T, st *store.Store, role string) (http.Handler, string) {
	t.Helper()
	cfg := adminTestConfig()
	svc, err := adminsvc.NewService(cfg, st.Pool())
	if err != nil {
		t.Fatal(err)
	}
	var id string
	err = st.Pool().QueryRow(context.Background(), `INSERT INTO admin_accounts(display_name,handle,role,status)VALUES('Test Admin',$1,$2,'ACTIVE')RETURNING id`, "test-"+strings.ToLower(role), role).Scan(&id)
	if err != nil {
		t.Fatal(err)
	}
	token := "admin-test-session-token-" + strings.ToLower(role)
	_, err = st.Pool().Exec(context.Background(), `INSERT INTO admin_auth_sessions(admin_id,token_hash,expires_at)VALUES($1,$2,now()+interval'30 minutes')`, id, svc.HashOpaque(token))
	if err != nil {
		t.Fatal(err)
	}
	return httpapi.NewServer(cfg, st).Router(), token
}

func TestAdminSurfaceRejectsPlayerSession(t *testing.T) {
	router, _ := provisionAdminSession(t, adminsvc.RoleReadOnly)
	req := httptest.NewRequest(http.MethodGet, "/admin/v1/dashboard", nil)
	req.AddCookie(&http.Cookie{Name: httpapi.SessionCookieName, Value: "player-token"})
	rr := httptest.NewRecorder()
	router.ServeHTTP(rr, req)
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("got %d want 401", rr.Code)
	}
}

func TestAdminRBACRejectsReadOnlyMutation(t *testing.T) {
	router, token := provisionAdminSession(t, adminsvc.RoleReadOnly)
	req := httptest.NewRequest(http.MethodPost, "/admin/v1/system/emergency/NEW_FIGHTS", strings.NewReader(`{"paused":true,"reason":"security test"}`))
	req.Header.Set("Content-Type", "application/json")
	req.AddCookie(&http.Cookie{Name: httpapi.AdminSessionCookieName, Value: token})
	rr := httptest.NewRecorder()
	router.ServeHTTP(rr, req)
	if rr.Code != http.StatusForbidden {
		t.Fatalf("got %d want 403: %s", rr.Code, rr.Body.String())
	}
}

func TestAdminMutationRejectsUntrustedOrigin(t *testing.T) {
	router, token := provisionAdminSession(t, adminsvc.RoleSuperAdmin)
	req := httptest.NewRequest(http.MethodPost, "/admin/v1/system/emergency/NEW_FIGHTS", strings.NewReader(`{"paused":true,"reason":"security test"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "https://attacker.invalid")
	req.AddCookie(&http.Cookie{Name: httpapi.AdminSessionCookieName, Value: token})
	rr := httptest.NewRecorder()
	router.ServeHTTP(rr, req)
	if rr.Code != http.StatusForbidden {
		t.Fatalf("got %d want 403: %s", rr.Code, rr.Body.String())
	}
}

func TestAdminAuthenticatedReadEndpoint(t *testing.T) {
	router, token := provisionAdminSession(t, adminsvc.RoleReadOnly)
	req := httptest.NewRequest(http.MethodGet, "/admin/v1/dashboard", nil)
	req.AddCookie(&http.Cookie{Name: httpapi.AdminSessionCookieName, Value: token})
	rr := httptest.NewRecorder()
	router.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK {
		t.Fatalf("got %d want 200: %s", rr.Code, rr.Body.String())
	}
}

func TestAdminAuditIsAppendOnly(t *testing.T) {
	st := newTestStore(t)
	var id string
	if err := st.Pool().QueryRow(context.Background(), `INSERT INTO admin_audit_events(action,target_type,target_id,reason,request_id)VALUES('TEST','system','test','test reason','request')RETURNING id`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	if _, err := st.Pool().Exec(context.Background(), `UPDATE admin_audit_events SET reason='tampered'WHERE id=$1`, id); err == nil {
		t.Fatal("audit update unexpectedly succeeded")
	}
	if _, err := st.Pool().Exec(context.Background(), `DELETE FROM admin_audit_events WHERE id=$1`, id); err == nil {
		t.Fatal("audit delete unexpectedly succeeded")
	}
}

func TestActiveAdminCannotUsePublicCredentialEnrollment(t *testing.T) {
	st := newTestStore(t)
	cfg := adminTestConfig()
	svc, err := adminsvc.NewService(cfg, st.Pool())
	if err != nil {
		t.Fatal(err)
	}
	if _, err = st.Pool().Exec(context.Background(), `INSERT INTO admin_accounts(display_name,handle,role,status)VALUES('Active Admin','active-admin','SUPER_ADMIN','ACTIVE')`); err != nil {
		t.Fatal(err)
	}
	if _, _, err = svc.BeginRegistration(context.Background(), "active-admin", ""); err == nil {
		t.Fatal("active admin unexpectedly entered public credential enrollment")
	}
}

func TestAdminReadSurfaceOnFreshDatabase(t *testing.T) {
	router, token := provisionAdminSession(t, adminsvc.RoleSuperAdmin)
	paths := []string{
		"/admin/v1/dashboard", "/admin/v1/audit", "/admin/v1/users", "/admin/v1/waitlist",
		"/admin/v1/catalog", "/admin/v1/market/rotations", "/admin/v1/missions", "/admin/v1/missions/metrics",
		"/admin/v1/fights", "/admin/v1/fights/night-control", "/admin/v1/finance/dashboard",
		"/admin/v1/finance/ledger", "/admin/v1/finance/deposits", "/admin/v1/finance/withdrawals",
		"/admin/v1/risk/users", "/admin/v1/risk/relationships", "/admin/v1/analytics", "/admin/v1/system",
		"/admin/v1/system/emergency", "/admin/v1/configs", "/admin/v1/configs/flags", "/admin/v1/admins",
	}
	for _, path := range paths {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.AddCookie(&http.Cookie{Name: httpapi.AdminSessionCookieName, Value: token})
		rr := httptest.NewRecorder()
		router.ServeHTTP(rr, req)
		if rr.Code != http.StatusOK {
			t.Errorf("GET %s: got %d: %s", path, rr.Code, rr.Body.String())
		}
	}
}
