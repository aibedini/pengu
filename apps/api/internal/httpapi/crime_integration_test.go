package httpapi_test

import (
	"context"
	"testing"
	"time"
)

func TestCrimeJobsJailBail(t *testing.T) {
	ctx := context.Background()
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	a := c.signup("crm-boss")
	b := c.signup("crm-pal")
	c.do("GET", "/api/v1/hideout", "", a, "")
	c.do("GET", "/api/v1/hideout", "", b, "")

	_, jobs := c.do("GET", "/api/v1/jobs", "", a, "")
	if jobs["energy"].(float64) != 10 || len(jobs["chapters"].([]any)) != 5 {
		t.Fatalf("jobs: %v", jobs)
	}
	ch1 := jobs["chapters"].([]any)[0].(map[string]any)
	if ch1["unlocked"] != true || jobs["chapters"].([]any)[1].(map[string]any)["unlocked"] != false {
		t.Fatalf("unlocks: %v", jobs["chapters"])
	}
	status, res := c.do("POST", "/api/v1/jobs/dock_toll", "", a, "")
	if status != 200 || res["energy"].(float64) != 8 {
		t.Fatalf("job: %d %v", status, res)
	}
	time.Sleep(600 * time.Millisecond)
	if status, _ := c.do("POST", "/api/v1/jobs/pickpocket", "", a, ""); status != 409 {
		t.Fatalf("locked chapter: %d", status)
	}
	time.Sleep(600 * time.Millisecond)
	if status, _ := c.do("POST", "/api/v1/jobs/nope", "", a, ""); status != 404 {
		t.Fatalf("unknown job: %d", status)
	}

	// Jail: no jobs, no raids; a stranger cannot pay bail, a family member can.
	if _, err := st.Pool().Exec(ctx, `UPDATE player_crime SET jail_until = now() + interval '90 minutes'
		WHERE user_id = (SELECT id FROM users WHERE username = 'crm-boss')`); err != nil {
		t.Fatal(err)
	}
	time.Sleep(600 * time.Millisecond)
	if status, body := c.do("POST", "/api/v1/jobs/fish_crates", "", a, ""); status != 409 || body["code"] != "JAILED" {
		t.Fatalf("jailed job: %d %v", status, body)
	}
	time.Sleep(600 * time.Millisecond)
	if status, _ := c.do("POST", "/api/v1/jail/crm-boss/bail", "", b, ""); status != 403 {
		t.Fatalf("stranger bail: %d", status)
	}
	if _, err := st.Pool().Exec(ctx, `
		WITH f AS (INSERT INTO families (name, tag, district_id) VALUES ('Crime Fam', 'CRM', 1) RETURNING id)
		INSERT INTO family_members (family_id, user_id, role)
		SELECT f.id, u.id, CASE WHEN u.username = 'crm-boss' THEN 'BOSS' ELSE 'MEMBER' END FROM f, users u WHERE u.username IN ('crm-boss', 'crm-pal')`); err != nil {
		t.Fatal(err)
	}
	_, jobs = c.do("GET", "/api/v1/jobs", "", b, "")
	mates := jobs["familyJailed"].([]any)
	if len(mates) != 1 || mates[0].(map[string]any)["bail"].(float64) != 120 {
		t.Fatalf("family jailed: %v", jobs)
	}
	time.Sleep(600 * time.Millisecond)
	if status, body := c.do("POST", "/api/v1/jail/crm-boss/bail", "", b, ""); status != 200 || body["fish"].(float64) != 120 {
		t.Fatalf("family bail: %d %v", status, body)
	}
	_, jobs = c.do("GET", "/api/v1/jobs", "", a, "")
	if jobs["jailUntil"] != nil {
		t.Fatalf("still jailed: %v", jobs)
	}
	time.Sleep(600 * time.Millisecond)
	if status, body := c.do("POST", "/api/v1/jail/crm-boss/bail", "", a, ""); status != 409 || body["code"] != "NOT_IN_JAIL" {
		t.Fatalf("bail when free: %d %v", status, body)
	}
}
