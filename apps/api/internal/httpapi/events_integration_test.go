package httpapi_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	adminsvc "pengu/internal/admin"
	"pengu/internal/httpapi"
)

func TestTimedEvents(t *testing.T) {
	ctx := context.Background()
	st := newTestStore(t)
	router, token := provisionAdminSessionOn(t, st, adminsvc.RoleContentAdmin)
	admin := func(method, path, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.AddCookie(&http.Cookie{Name: httpapi.AdminSessionCookieName, Value: token})
		rr := httptest.NewRecorder()
		router.ServeHTTP(rr, req)
		return rr
	}
	start := time.Now().Add(-time.Minute).UTC().Format(time.RFC3339)
	end := time.Now().Add(48 * time.Hour).UTC().Format(time.RFC3339)
	if rr := admin("POST", "/admin/v1/events", `{"kind":"street_fish","title":"Weekend","multiplier":200,"goal":1,"startsAt":"`+start+`","endsAt":"`+end+`"}`); rr.Code != 400 {
		t.Fatalf("no reason: %d", rr.Code)
	}
	if rr := admin("POST", "/admin/v1/events", `{"kind":"coins","title":"Weekend","multiplier":200,"goal":1,"startsAt":"`+start+`","endsAt":"`+end+`","reason":"weekend event"}`); rr.Code != 400 {
		t.Fatalf("bad kind: %d", rr.Code)
	}
	rr := admin("POST", "/admin/v1/events", `{"kind":"street_fish","title":"Weekend brawl","multiplier":200,"goal":1,"startsAt":"`+start+`","endsAt":"`+end+`","reason":"weekend event for testing"}`)
	if rr.Code != 201 {
		t.Fatalf("create: %d %s", rr.Code, rr.Body.String())
	}
	var audited int
	_ = st.Pool().QueryRow(ctx, `SELECT count(*) FROM admin_audit_events WHERE action = 'ADMIN_SCHEDULE_EVENT'`).Scan(&audited)
	if audited != 1 {
		t.Fatalf("audit rows: %d", audited)
	}
	if rr := admin("GET", "/admin/v1/events", ""); rr.Code != 200 || !strings.Contains(rr.Body.String(), "Weekend brawl") {
		t.Fatalf("list: %d %s", rr.Code, rr.Body.String())
	}

	c := newPenguinClient(t, st)
	p := c.signup("evt-player")
	c.do("GET", "/api/v1/hideout", "", p, "")
	status, f := c.do("POST", "/api/v1/street/fight", "", p, "evt-street-1")
	if status != 200 {
		t.Fatalf("street: %d %v", status, f)
	}
	want := map[string]float64{"WIN": 30, "DRAW": 20, "LOSS": 10}[f["result"].(string)]
	if f["fish"].(float64) != want {
		t.Fatalf("doubled fish: %v want %v", f["fish"], want)
	}
	_, ev := c.do("GET", "/api/v1/events", "", p, "")
	e := ev["events"].([]any)[0].(map[string]any)
	if e["state"] != "RUNNING" || e["points"].(float64) < 1 || e["rank"].(float64) != 1 {
		t.Fatalf("event view: %v", ev)
	}
	id := e["id"].(string)
	if status, _ := c.do("POST", "/api/v1/events/"+id+"/claim", "", p, ""); status != 409 {
		t.Fatalf("claim while running: %d", status)
	}
	_, _ = st.Pool().Exec(ctx, `UPDATE game_events SET starts_at = now() - interval '2 days', ends_at = now() - interval '1 minute'`)
	time.Sleep(600 * time.Millisecond)
	status, got := c.do("POST", "/api/v1/events/"+id+"/claim", "", p, "")
	if status != 200 || got["fish"].(float64) != 700 {
		t.Fatalf("claim: %d %v", status, got)
	}
	time.Sleep(600 * time.Millisecond)
	if status, _ := c.do("POST", "/api/v1/events/"+id+"/claim", "", p, ""); status != 409 {
		t.Fatalf("second claim: %d", status)
	}
	if rr := admin("POST", "/admin/v1/events/"+id+"/cancel", `{"reason":"too late to cancel"}`); rr.Code != 409 {
		t.Fatalf("cancel ended: %d", rr.Code)
	}
}
