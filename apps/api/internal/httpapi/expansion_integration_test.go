package httpapi_test

import (
	"context"
	"fmt"
	"testing"
	"time"
)

func TestSecondHideout(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookie := c.signup("expander")
	_, h := c.do("GET", "/api/v1/hideout", "", cookie, "")
	home := h["id"].(string)
	homeDistrict := int(h["district"].(map[string]any)["id"].(float64))
	other := homeDistrict%4 + 1

	status, body := c.do("POST", "/api/v1/hideouts", fmt.Sprintf(`{"districtId":%d}`, other), cookie, "")
	if status != 409 || body["code"] != "REQUIREMENT_NOT_MET" {
		t.Fatalf("found too early: %d %v", status, body)
	}
	ctx := context.Background()
	if _, err := st.ExecForTest(ctx, `UPDATE hideout_buildings SET level = 6 WHERE building = 'headquarters';
		INSERT INTO hideout_research (hideout_id, tech, researched_at) SELECT id, 'franchise', now() FROM hideouts;
		UPDATE hideouts SET fish_milli = 10000000, ice_milli = 5000000, pearls_milli = 5000000, contraband_milli = 5000000, arms_milli = 5000000`); err != nil {
		t.Fatal(err)
	}
	if status, body := c.do("POST", "/api/v1/hideouts", fmt.Sprintf(`{"districtId":%d}`, homeDistrict), cookie, ""); status != 409 || body["code"] != "DISTRICT_TAKEN" {
		t.Fatalf("found in home district: %d %v", status, body)
	}
	status, body = c.do("POST", "/api/v1/hideouts", fmt.Sprintf(`{"districtId":%d,"name":"Uptown"}`, other), cookie, "")
	if status != 201 || body["isHome"].(bool) || body["name"] != "Uptown" || int(body["district"].(map[string]any)["id"].(float64)) != other {
		t.Fatalf("found: %d %v", status, body)
	}
	branch := body["id"].(string)
	time.Sleep(time.Second)
	if status, body := c.do("POST", "/api/v1/hideouts", `{"districtId":4}`, cookie, ""); status != 409 {
		t.Fatalf("third hideout: %d %v", status, body)
	}
	_, list := c.do("GET", "/api/v1/hideouts", "", cookie, "")
	hs := list["hideouts"].([]any)
	if len(hs) != 2 || hs[0].(map[string]any)["id"] != branch || !hs[0].(map[string]any)["active"].(bool) {
		t.Fatalf("hideouts = %v", list)
	}
	// The turf team stays the home district.
	_, turf := c.do("GET", "/api/v1/turf", "", cookie, "")
	if int(turf["me"].(map[string]any)["districtId"].(float64)) != homeDistrict {
		t.Fatalf("turf team = %v, want home %d", turf["me"], homeDistrict)
	}

	// Ship 100 fish from the branch to home: 5 lost on the way.
	var before int64
	st.Pool().QueryRow(ctx, `SELECT fish_milli FROM hideouts WHERE id = $1`, home).Scan(&before) //nolint:errcheck
	status, body = c.do("POST", "/api/v1/hideouts/transfer", fmt.Sprintf(`{"to":%q,"goods":{"fish":100}}`, home), cookie, "")
	if status != 200 {
		t.Fatalf("transfer: %d %v", status, body)
	}
	var after int64
	st.Pool().QueryRow(ctx, `SELECT fish_milli FROM hideouts WHERE id = $1`, home).Scan(&after) //nolint:errcheck
	if d := after - before; d < 95000 || d > 96000 {
		t.Fatalf("home got %d milli fish, want ~95000", d)
	}
	if status, _ := c.do("POST", "/api/v1/hideouts/"+home+"/select", "", cookie, ""); status != 200 {
		t.Fatalf("select home: %d", status)
	}
	_, h = c.do("GET", "/api/v1/hideout", "", cookie, "")
	if h["id"] != home || !h["isHome"].(bool) {
		t.Fatalf("active after select = %v", h["id"])
	}
}

func TestGodfatherFavor(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	winner := c.signup("don")
	loser := c.signup("nobody")
	c.do("GET", "/api/v1/hideout", "", winner, "")
	c.do("GET", "/api/v1/hideout", "", loser, "")
	ctx := context.Background()
	if _, err := st.ExecForTest(ctx, `
		INSERT INTO turf_results (night, district_id, fighters, wins, draws, losses, score_milli, rank, won, pot, payout_each)
		VALUES ('2026-12-04', 1, 1, 1, 0, 0, 1000, 1, true, 40, 40), ('2026-12-04', 2, 1, 0, 0, 1, 0, 2, false, 0, 0);
		INSERT INTO turf_members (night, user_id, district_id, stake, outcome)
		SELECT '2026-12-04', h.user_id, h.district_id, 20, CASE WHEN h.district_id = 1 THEN 'WON' ELSE 'LOST' END FROM hideouts h`); err != nil {
		t.Fatal(err)
	}
	_, g := c.do("GET", "/api/v1/godfather", "", winner, "")
	if !g["eligible"].(bool) || g["night"] != "2026-12-04" || len(g["favors"].([]any)) != 3 {
		t.Fatalf("winner godfather = %v", g)
	}
	if status, body := c.do("POST", "/api/v1/godfather/claim", `{"favor":"tribute"}`, loser, ""); status != 403 {
		t.Fatalf("loser claim: %d %v", status, body)
	}
	status, body := c.do("POST", "/api/v1/godfather/claim", `{"favor":"shield"}`, winner, "")
	if status != 200 || body["claimed"] != "shield" {
		t.Fatalf("claim: %d %v", status, body)
	}
	if status, _ := c.do("POST", "/api/v1/godfather/claim", `{"favor":"tribute"}`, winner, ""); status != 409 {
		t.Fatalf("second claim: %d", status)
	}
	_, h := c.do("GET", "/api/v1/hideout", "", winner, "")
	if h["shieldUntil"] == nil {
		t.Fatalf("no shield after favour: %v", h["shieldUntil"])
	}
}

func TestMentorMissions(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookie := c.signup("rookie")
	status, m := c.do("GET", "/api/v1/mentor", "", cookie, "")
	if status != 200 || m["step"].(float64) != 0 || m["ready"].(bool) || len(m["steps"].([]any)) != 10 {
		t.Fatalf("mentor: %d %v", status, m)
	}
	if status, body := c.do("POST", "/api/v1/mentor/claim", "", cookie, ""); status != 409 || body["code"] != "NOT_READY" {
		t.Fatalf("claim early: %d %v", status, body)
	}
	if status, _ := c.do("POST", "/api/v1/hideout/buildings/1/upgrade", `{"building":"fish_market"}`, cookie, ""); status != 200 {
		t.Fatalf("build: %d", status)
	}
	// Building is enough to count: the mission checks the building row, so finish it.
	ctx := context.Background()
	if _, err := st.ExecForTest(ctx, `INSERT INTO hideout_buildings (hideout_id, slot, building, level)
		SELECT id, 1, 'fish_market', 1 FROM hideouts ON CONFLICT DO NOTHING`); err != nil {
		t.Fatal(err)
	}
	status, body := c.do("POST", "/api/v1/mentor/claim", "", cookie, "")
	if status != 200 || body["rewardFish"].(float64) != 100 || body["mentor"].(map[string]any)["step"].(float64) != 1 {
		t.Fatalf("claim: %d %v", status, body)
	}
	if status, _ := c.do("POST", "/api/v1/mentor/claim", "", cookie, ""); status != 409 {
		t.Fatalf("claim step 2 before HQ 2: %d", status)
	}
}
