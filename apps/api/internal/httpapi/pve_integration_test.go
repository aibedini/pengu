package httpapi_test

import (
	"context"
	"testing"
	"time"
)

func TestGangsBossAndUnits(t *testing.T) {
	ctx := context.Background()
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	a := c.signup("pve-a")
	b := c.signup("pve-b")
	c.do("GET", "/api/v1/hideout", "", a, "")
	c.do("GET", "/api/v1/hideout", "", b, "")
	// Put both in the same district.
	_, _ = st.Pool().Exec(ctx, `UPDATE hideouts SET district_id = 1`)

	// No fighters yet: the gang fight is refused.
	if status, body := c.do("POST", "/api/v1/gangs/attack", "", a, ""); status != 409 || body["code"] != "CREW_REQUIRED" {
		t.Fatalf("no crew: %d %v", status, body)
	}
	// A strong crew beats gang 1 almost always; force the odds anyway.
	_, _ = st.Pool().Exec(ctx, `UPDATE hideouts SET crew_total = 200, crew_muscle = 200`)
	status, g := c.do("GET", "/api/v1/gangs", "", a, "")
	if status != 200 || g["level"].(float64) != 1 || g["chance"].(float64) < 0.9 {
		t.Fatalf("gangs: %d %v", status, g)
	}
	status, res := c.do("POST", "/api/v1/gangs/attack", "", a, "")
	if status != 200 {
		t.Fatalf("attack: %d %v", status, res)
	}
	// Resting now.
	if status, body := c.do("POST", "/api/v1/gangs/attack", "", a, ""); status != 409 || body["code"] != "CREW_RESTING" {
		t.Fatalf("rest: %d %v", status, body)
	}
	var muscle int
	_ = st.Pool().QueryRow(ctx, `SELECT crew_muscle FROM hideouts h JOIN users u ON u.id = h.user_id WHERE u.username = 'pve-a'`).Scan(&muscle)
	if muscle >= 200 {
		t.Fatalf("no crew lost: %d", muscle)
	}

	// Units need their building.
	if status, _ := c.do("PUT", "/api/v1/hideout/crew", `{"jobs":{"muscle":10,"shooters":5}}`, a, ""); status != 409 {
		t.Fatalf("shooters without armory: %d", status)
	}
	_, _ = st.Pool().Exec(ctx, `INSERT INTO hideout_buildings (hideout_id, slot, building, level)
		SELECT h.id, 15, 'armory', 2 FROM hideouts h JOIN users u ON u.id = h.user_id WHERE u.username = 'pve-a'`)
	if status, body := c.do("PUT", "/api/v1/hideout/crew", `{"jobs":{"muscle":10,"shooters":10}}`, a, ""); status != 200 {
		t.Fatalf("shooters with armory: %d %v", status, body)
	} else if crew := body["crew"].(map[string]any); crew["unitCaps"].(map[string]any)["shooters"].(float64) != 10 || crew["attackPower"].(float64) != 10*10+10*22 {
		t.Fatalf("crew: %v", crew)
	}
	time.Sleep(1100 * time.Millisecond)
	if status, _ := c.do("PUT", "/api/v1/hideout/crew", `{"jobs":{"shooters":11}}`, a, ""); status != 409 {
		t.Fatalf("over the cap: %d", status)
	}

	// The boss spawns on sight and can be hit 3 times a day.
	status, boss := c.do("GET", "/api/v1/boss", "", a, "")
	if status != 200 || boss["hitsLeft"].(float64) != 3 {
		t.Fatalf("boss: %d %v", status, boss)
	}
	for i := 0; i < 3; i++ {
		time.Sleep(600 * time.Millisecond)
		if status, body := c.do("POST", "/api/v1/boss/hit", "", a, ""); status != 200 || body["damage"].(float64) <= 0 {
			t.Fatalf("hit %d: %d %v", i, status, body)
		}
	}
	time.Sleep(600 * time.Millisecond)
	if status, body := c.do("POST", "/api/v1/boss/hit", "", a, ""); status != 409 || body["code"] != "NO_HITS_LEFT" {
		t.Fatalf("4th hit: %d %v", status, body)
	}
	// Nearly dead: b's hit finishes it and both get paid.
	_, _ = st.Pool().Exec(ctx, `UPDATE district_bosses SET hp = 1`)
	status, kill := c.do("POST", "/api/v1/boss/hit", "", b, "")
	if status != 200 || kill["killed"] != true {
		t.Fatalf("kill: %d %v", status, kill)
	}
	var paid int
	_ = st.Pool().QueryRow(ctx, `SELECT count(*) FROM boss_hits WHERE reward >= 100`).Scan(&paid)
	if paid != 2 {
		t.Fatalf("paid hitters: %d", paid)
	}
	time.Sleep(600 * time.Millisecond)
	if status, body := c.do("POST", "/api/v1/boss/hit", "", b, ""); status != 409 || body["code"] != "BOSS_DEFEATED" {
		t.Fatalf("after kill: %d %v", status, body)
	}
	var notes int
	_ = st.Pool().QueryRow(ctx, `SELECT count(*) FROM notifications WHERE kind = 'boss_defeated'`).Scan(&notes)
	if notes != 2 {
		t.Fatalf("boss_defeated notes: %d", notes)
	}
}
