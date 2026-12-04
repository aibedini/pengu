package httpapi_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"pengu/internal/config"
	"pengu/internal/httpapi"
	"pengu/internal/store"
)

// These integration tests require a real PostgreSQL with migrations
// applied. Set PENGU_TEST_DATABASE_URL to run them, e.g.:
//
//	docker run -d --rm --name pengu-test-pg -e POSTGRES_PASSWORD=test -p 55432:5432 postgres:16-alpine
//	PENGU_TEST_DATABASE_URL="postgres://postgres:test@localhost:55432/postgres?sslmode=disable" go test ./apps/api/...
func testDatabaseURL(t *testing.T) string {
	t.Helper()
	url := os.Getenv("PENGU_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("PENGU_TEST_DATABASE_URL not set; skipping integration test")
	}
	return url
}

// resetSchema drops the public schema and applies every migrations/*.up.sql
// in filename order.
func resetSchema(t *testing.T, st *store.Store) {
	t.Helper()
	ctx := context.Background()

	// Extensions are database-global; keep them in the shared public schema
	// (the migration's CREATE EXTENSION IF NOT EXISTS then no-ops) so
	// parallel test packages don't drop them from under each other.
	if _, err := st.ExecForTest(ctx,
		`CREATE EXTENSION IF NOT EXISTS pgcrypto SCHEMA public;
		 CREATE EXTENSION IF NOT EXISTS citext SCHEMA public;`); err != nil {
		t.Fatalf("create extensions: %v", err)
	}
	if _, err := st.ExecForTest(ctx, `DROP SCHEMA IF EXISTS `+testSchema+` CASCADE; CREATE SCHEMA `+testSchema+`;`); err != nil {
		t.Fatalf("reset schema: %v", err)
	}

	_, thisFile, _, _ := runtime.Caller(0)
	migrationsDir := filepath.Join(filepath.Dir(thisFile), "..", "..", "..", "..", "migrations")
	ups, err := filepath.Glob(filepath.Join(migrationsDir, "*.up.sql"))
	if err != nil || len(ups) == 0 {
		t.Fatalf("find migrations: %v (found %d)", err, len(ups))
	}
	for _, migration := range ups {
		sql, err := os.ReadFile(migration)
		if err != nil {
			t.Fatalf("read migration %s: %v", migration, err)
		}
		if _, err := st.ExecForTest(ctx, string(sql)); err != nil {
			t.Fatalf("apply migration %s: %v", migration, err)
		}
	}
}

// testSchema isolates this package's tests from other packages running in
// parallel against the same test database.
const testSchema = "pengu_test_httpapi"

func newTestStore(t *testing.T) *store.Store {
	t.Helper()
	st, err := store.New(context.Background(), testDatabaseURL(t)+"&search_path="+testSchema+"%2Cpublic")
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(st.Close)
	resetSchema(t, st)
	return st
}

// TestSignupCapacityRace fires concurrent signups at a tiny capacity and
// asserts that the transactional SELECT ... FOR UPDATE capacity check never
// lets invited users exceed MAX_ACTIVE_PLAYERS.
func TestSignupCapacityRace(t *testing.T) {
	st := newTestStore(t)
	ctx := context.Background()

	const maxActive = 5
	const signups = 50

	results := make(chan store.Admission, signups)
	var wg sync.WaitGroup
	for i := 0; i < signups; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			// Distinct, pre-hashed password; hashing cost is irrelevant here.
			_, a, err := st.CreateUserWithAdmission(ctx,
				fmt.Sprintf("racer-%03d", i), "$argon2id$fake", maxActive, 48*time.Hour, "")
			if err != nil {
				t.Errorf("signup %d: %v", i, err)
				return
			}
			results <- a
		}(i)
	}
	wg.Wait()
	close(results)

	invited, waitlisted := 0, 0
	positions := map[int]bool{}
	for a := range results {
		switch a.Status {
		case store.AdmissionInvited:
			invited++
			if a.InviteExpiresAt == nil {
				t.Error("invited admission has no invite_expires_at")
			}
		case store.AdmissionWaitlisted:
			waitlisted++
			if a.WaitlistPosition == nil {
				t.Error("waitlisted admission has no position")
				continue
			}
			if positions[*a.WaitlistPosition] {
				t.Errorf("duplicate waitlist position %d", *a.WaitlistPosition)
			}
			positions[*a.WaitlistPosition] = true
		default:
			t.Errorf("unexpected status %q", a.Status)
		}
	}

	if invited != maxActive {
		t.Errorf("invited count: got %d, want %d (capacity must never be exceeded)", invited, maxActive)
	}
	if waitlisted != signups-maxActive {
		t.Errorf("waitlisted count: got %d, want %d", waitlisted, signups-maxActive)
	}

	cap, err := st.GetCapacity(ctx)
	if err != nil {
		t.Fatalf("GetCapacity: %v", err)
	}
	if cap.ActiveCount != maxActive {
		t.Errorf("active_count: got %d, want %d", cap.ActiveCount, maxActive)
	}
}

// TestAuthFlow exercises the HTTP auth + admission endpoints against a real
// database: signup (invited), me, position, duplicate signup, logout, login.
func TestAuthFlow(t *testing.T) {
	st := newTestStore(t)

	cfg := config.Config{
		AppEnv:           "development",
		SessionTTL:       168 * time.Hour,
		MaxActivePlayers: 1000,
	}
	srv := httptest.NewServer(httpapi.NewServer(cfg, st).Router())
	t.Cleanup(srv.Close)

	client := &http.Client{}

	do := func(method, path, body, cookie string) (int, http.Header, map[string]any) {
		t.Helper()
		var req *http.Request
		var err error
		if body != "" {
			req, err = http.NewRequest(method, srv.URL+path, strings.NewReader(body))
		} else {
			req, err = http.NewRequest(method, srv.URL+path, nil)
		}
		if err != nil {
			t.Fatalf("build request: %v", err)
		}
		req.Header.Set("Content-Type", "application/json")
		if cookie != "" {
			req.Header.Set("Cookie", cookie)
		}
		resp, err := client.Do(req)
		if err != nil {
			t.Fatalf("%s %s: %v", method, path, err)
		}
		defer resp.Body.Close()
		var out map[string]any
		_ = json.NewDecoder(resp.Body).Decode(&out) // 204 has no body
		return resp.StatusCode, resp.Header, out
	}

	// Public capacity endpoint.
	status, _, body := do("GET", "/api/v1/admission/status", "", "")
	if status != 200 {
		t.Fatalf("admission/status: got %d", status)
	}
	if body["maxActivePlayers"].(float64) != 1000 || body["capacityFull"].(bool) {
		t.Fatalf("admission/status body: %v", body)
	}

	// Signup with capacity available -> INVITED, session cookie set.
	status, header, body := do("POST", "/api/v1/auth/signup", `{"username":"frosty","password":"super-secret-pw"}`, "")
	if status != 201 {
		t.Fatalf("signup: got %d, body %v", status, body)
	}
	if body["admissionStatus"] != "INVITED" {
		t.Fatalf("signup admissionStatus: %v", body["admissionStatus"])
	}
	cookies := header.Values("Set-Cookie")
	if len(cookies) == 0 || !strings.Contains(cookies[0], "pengu_session=") {
		t.Fatalf("signup did not set pengu_session cookie: %v", cookies)
	}
	if !strings.Contains(cookies[0], "HttpOnly") || !strings.Contains(cookies[0], "SameSite=Lax") {
		t.Fatalf("cookie flags wrong (want HttpOnly + SameSite=Lax): %v", cookies[0])
	}
	if strings.Contains(cookies[0], "Secure") {
		t.Fatalf("cookie must not be Secure outside production: %v", cookies[0])
	}
	sessionCookie := strings.Split(cookies[0], ";")[0]

	// me.
	status, _, body = do("GET", "/api/v1/auth/me", "", sessionCookie)
	if status != 200 || body["admissionStatus"] != "INVITED" || body["walletLinked"] != false {
		t.Fatalf("me: status %d body %v", status, body)
	}

	// position.
	status, _, body = do("GET", "/api/v1/admission/position", "", sessionCookie)
	if status != 200 || body["status"] != "INVITED" || body["inviteExpiresAt"] == nil {
		t.Fatalf("position: status %d body %v", status, body)
	}

	// duplicate username -> 409 with {code, message}.
	status, _, body = do("POST", "/api/v1/auth/signup", `{"username":"FROSTY","password":"another-secret"}`, "")
	if status != 409 || body["code"] == nil || body["message"] == nil {
		t.Fatalf("duplicate signup: status %d body %v", status, body)
	}

	// short password -> 400.
	status, _, body = do("POST", "/api/v1/auth/signup", `{"username":"shorty","password":"pw"}`, "")
	if status != 400 {
		t.Fatalf("short password: status %d body %v", status, body)
	}

	// logout -> 204, then me -> 401.
	status, _, _ = do("POST", "/api/v1/auth/logout", "", sessionCookie)
	if status != 204 {
		t.Fatalf("logout: got %d", status)
	}
	status, _, body = do("GET", "/api/v1/auth/me", "", sessionCookie)
	if status != 401 || body["code"] == nil {
		t.Fatalf("me after logout: status %d body %v", status, body)
	}

	// login -> 200.
	status, header, body = do("POST", "/api/v1/auth/login", `{"username":"frosty","password":"super-secret-pw"}`, "")
	if status != 200 || body["admissionStatus"] != "INVITED" {
		t.Fatalf("login: status %d body %v", status, body)
	}

	// wrong password -> 401.
	status, _, body = do("POST", "/api/v1/auth/login", `{"username":"frosty","password":"wrong-password-1"}`, "")
	if status != 401 {
		t.Fatalf("login wrong password: status %d body %v", status, body)
	}

	_ = header
}

// MAX_ACTIVE_PLAYERS=0 means no cap: every signup is invited, none waitlisted.
func TestSignupUncapped(t *testing.T) {
	st := newTestStore(t)
	cfg := config.Config{AppEnv: "development", SessionTTL: time.Hour, MaxActivePlayers: 0, GameTimezone: "UTC", LoadoutLockTime: "23:55", FightTime: "00:00"}
	srv := httptest.NewServer(httpapi.NewServer(cfg, st).Router())
	t.Cleanup(srv.Close)
	for i := 0; i < 5; i++ {
		body := fmt.Sprintf(`{"username":"open-%d","password":"integration-secret"}`, i)
		resp, err := http.Post(srv.URL+"/api/v1/auth/signup", "application/json", strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		var out map[string]any
		_ = json.NewDecoder(resp.Body).Decode(&out)
		resp.Body.Close()
		if resp.StatusCode != 201 {
			t.Fatalf("signup %d: %d %v", i, resp.StatusCode, out)
		}
		if out["admissionStatus"] != "INVITED" {
			t.Fatalf("signup %d admissionStatus = %v, want INVITED", i, out["admissionStatus"])
		}
	}
	resp, err := http.Get(srv.URL + "/api/v1/admission/status")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var status map[string]any
	_ = json.NewDecoder(resp.Body).Decode(&status)
	if status["capacityFull"] != false || status["maxActivePlayers"] != float64(0) {
		t.Fatalf("admission status = %v, want uncapped", status)
	}
}
