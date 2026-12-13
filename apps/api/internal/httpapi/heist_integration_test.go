package httpapi_test

import (
	"context"
	"testing"
	"time"
)

func TestFamilyHeist(t *testing.T) {
	ctx := context.Background()
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	names := []string{"hst-boss", "hst-a", "hst-b", "hst-c"}
	tok := map[string]string{}
	for _, n := range names {
		tok[n] = c.signup(n)
		c.do("GET", "/api/v1/hideout", "", tok[n], "")
	}
	if _, err := st.Pool().Exec(ctx, `
		WITH f AS (INSERT INTO families (name, tag, district_id) VALUES ('Heist Fam', 'HST', 1) RETURNING id)
		INSERT INTO family_members (family_id, user_id, role)
		SELECT f.id, u.id, CASE WHEN u.username = 'hst-boss' THEN 'BOSS' ELSE 'MEMBER' END FROM f, users u WHERE u.username LIKE 'hst-%'`); err != nil {
		t.Fatal(err)
	}
	if status, _ := c.do("POST", "/api/v1/family/heist", `{"kind":"bank_truck"}`, tok["hst-a"], ""); status != 403 {
		t.Fatalf("member plans: %d", status)
	}
	if status, body := c.do("POST", "/api/v1/family/heist", `{"kind":"bank_truck"}`, tok["hst-boss"], ""); status != 200 {
		t.Fatalf("plan: %d %v", status, body)
	}
	time.Sleep(600 * time.Millisecond)
	if status, _ := c.do("POST", "/api/v1/family/heist", `{"kind":"bank_truck"}`, tok["hst-boss"], ""); status != 409 {
		t.Fatalf("second plan: %d", status)
	}
	seats := map[string]string{"hst-boss": "DRIVER", "hst-a": "MUSCLE", "hst-b": "MUSCLE", "hst-c": "LOOKOUT"}
	if status, _ := c.do("POST", "/api/v1/family/heist/start", "", tok["hst-boss"], ""); status != 409 {
		t.Fatalf("start empty: %d", status)
	}
	for n, r := range seats {
		time.Sleep(600 * time.Millisecond)
		if status, body := c.do("POST", "/api/v1/family/heist/join", `{"role":"`+r+`"}`, tok[n], ""); status != 204 {
			t.Fatalf("join %s: %d %v", n, status, body)
		}
	}
	_, h := c.do("GET", "/api/v1/family/heist", "", tok["hst-a"], "")
	if len(h["heist"].(map[string]any)["crew"].([]any)) != 4 {
		t.Fatalf("crew: %v", h)
	}
	time.Sleep(600 * time.Millisecond)
	status, body := c.do("POST", "/api/v1/family/heist/start", "", tok["hst-boss"], "")
	if status != 200 || body["chance"].(float64) < 15 {
		t.Fatalf("start: %d %v", status, body)
	}
	_, _ = st.Pool().Exec(ctx, `UPDATE family_heists SET ends_at = now() - interval '1 minute'`)
	_, h = c.do("GET", "/api/v1/family/heist", "", tok["hst-c"], "")
	heist := h["heist"].(map[string]any)
	if heist["status"] != "DONE" || heist["success"] == nil {
		t.Fatalf("resolved: %v", h)
	}
	if h["nextStartAt"] == nil {
		t.Fatalf("cooldown missing: %v", h)
	}
	var heat int
	_ = st.Pool().QueryRow(ctx, `SELECT heat FROM player_crime pc JOIN users u ON u.id = pc.user_id WHERE u.username = 'hst-c'`).Scan(&heat)
	if heat < 10 {
		t.Fatalf("heat: %d", heat)
	}
	_, n := c.do("GET", "/api/v1/notifications", "", tok["hst-b"], "")
	kinds := map[string]bool{}
	for _, x := range n["notifications"].([]any) {
		kinds[x.(map[string]any)["kind"].(string)] = true
	}
	if !kinds["heist_done"] || !kinds["heist_planned"] {
		t.Fatalf("notifications: %v", kinds)
	}
}
