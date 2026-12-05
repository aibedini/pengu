package httpapi_test

import (
	"context"
	"testing"
)

func TestFightMissions(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookie := c.signup("mission-runner")
	ctx := context.Background()

	status, body := c.do("GET", "/api/v1/missions", "", cookie, "")
	if status != 200 || len(body["daily"].([]any)) != 3 || len(body["weekly"].([]any)) != 6 {
		t.Fatalf("missions: %d %v", status, body)
	}
	if status, body = c.do("POST", "/api/v1/missions/street_3/claim", "", cookie, ""); status != 409 || body["code"] != "MISSION_NOT_READY" {
		t.Fatalf("claim early: %d %v", status, body)
	}
	if status, _ = c.do("POST", "/api/v1/missions/nope/claim", "", cookie, ""); status != 404 {
		t.Fatalf("unknown mission: %d", status)
	}
	// Three street fights today (the server counts them, never the client).
	for i := 0; i < 3; i++ {
		if status, body = c.do("POST", "/api/v1/street/fight", "", cookie, "idem-mission-"+itoa(i+1)); status != 200 {
			t.Fatalf("street fight: %d %v", status, body)
		}
	}
	_, body = c.do("GET", "/api/v1/missions", "", cookie, "")
	street := body["daily"].([]any)[0].(map[string]any)
	if street["key"] != "street_3" || street["progress"].(float64) != 3 || street["ready"] != true {
		t.Fatalf("street_3 after 3 fights: %v", street)
	}
	var fishBefore int64
	_ = st.Pool().QueryRow(ctx, `SELECT fish_milli / 1000 FROM hideouts WHERE user_id = (SELECT id FROM users WHERE username = 'mission-runner') AND is_home`).Scan(&fishBefore)
	if status, body = c.do("POST", "/api/v1/missions/street_3/claim", "", cookie, ""); status != 200 || body["claimed"] != true {
		t.Fatalf("claim: %d %v", status, body)
	}
	var fishAfter int64
	_ = st.Pool().QueryRow(ctx, `SELECT fish_milli / 1000 FROM hideouts WHERE user_id = (SELECT id FROM users WHERE username = 'mission-runner') AND is_home`).Scan(&fishAfter)
	if fishAfter-fishBefore < 40 {
		t.Fatalf("fish not paid: %d -> %d", fishBefore, fishAfter)
	}
	if status, body = c.do("POST", "/api/v1/missions/street_3/claim", "", cookie, ""); status != 409 || body["code"] != "ALREADY_CLAIMED" {
		t.Fatalf("second claim: %d %v", status, body)
	}
}
