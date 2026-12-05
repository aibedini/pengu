package httpapi_test

import (
	"context"
	"testing"
)

func TestTurfAndDistrictMove(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookie := c.signup("capo-a")

	status, body := c.do("GET", "/api/v1/turf", "", cookie, "")
	if status != 200 {
		t.Fatalf("GET /turf: %d %v", status, body)
	}
	districts := body["districts"].([]any)
	if len(districts) != 4 {
		t.Fatalf("districts = %v", districts)
	}
	me := body["me"].(map[string]any)
	home := int(me["districtId"].(float64))
	if home == 0 || me["moveAvailableAt"] != nil {
		t.Fatalf("me = %v", me)
	}
	if body["coinValueToman"].(float64) != 1000 || body["stakeCoins"].(float64) != 20 {
		t.Fatalf("economy fields = %v", body)
	}

	target := home%4 + 1
	status, body = c.do("POST", "/api/v1/hideout/district", `{"districtId":`+itoa(target)+`}`, cookie, "")
	if status != 200 {
		t.Fatalf("move: %d %v", status, body)
	}
	if got := int(body["district"].(map[string]any)["id"].(float64)); got != target {
		t.Fatalf("district after move = %d, want %d", got, target)
	}
	// Second move inside the cooldown is refused.
	status, body = c.do("POST", "/api/v1/hideout/district", `{"districtId":`+itoa(home)+`}`, cookie, "")
	if status != 409 || body["code"] != "MOVE_COOLDOWN" {
		t.Fatalf("second move: %d %v", status, body)
	}
	for _, bad := range []string{`{"districtId":99}`, `{"districtId":` + itoa(target) + `}`} {
		if status, body = c.do("POST", "/api/v1/hideout/district", bad, cookie, ""); status != 400 && status != 409 {
			t.Fatalf("bad move %s: %d %v", bad, status, body)
		}
	}
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var b []byte
	for n > 0 {
		b = append([]byte{byte('0' + n%10)}, b...)
		n /= 10
	}
	return string(b)
}

func TestTurfLiveRivalriesAndJoinCap(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookie := c.signup("capo-live")

	status, body := c.do("GET", "/api/v1/turf/live", "", cookie, "")
	if status != 200 || body["weeklyHolder"] != nil {
		t.Fatalf("GET /turf/live: %d %v", status, body)
	}
	if status, body = c.do("GET", "/api/v1/rivalries", "", cookie, ""); status != 200 || len(body["rivalries"].([]any)) != 0 {
		t.Fatalf("GET /rivalries: %d %v", status, body)
	}
	if status, body = c.do("POST", "/api/v1/rivalries", `{"fightId":"00000000-0000-0000-0000-000000000001"}`, cookie, ""); status != 409 || body["code"] != "RIVALRY_NOT_ALLOWED" {
		t.Fatalf("revenge for an unknown fight: %d %v", status, body)
	}
	if status, _ = c.do("POST", "/api/v1/rivalries/00000000-0000-0000-0000-000000000001/accept", "", cookie, ""); status != 404 {
		t.Fatalf("accept unknown: %d", status)
	}

	// 30 fighters enlisted last night, 15 of them (50%) for district 2:
	// district 2 takes no new families.
	ctx := context.Background()
	if _, err := st.ExecForTest(ctx, `
		WITH u AS (INSERT INTO users (username, password_hash, referral_code)
		           SELECT 'cap-' || g, 'x', 'CAPREF' || g FROM generate_series(1, 30) g RETURNING id, username)
		INSERT INTO turf_members (night, user_id, district_id, stake)
		SELECT '2026-08-01', id, CASE WHEN substr(username, 5)::int <= 15 THEN 2 ELSE 1 + (substr(username, 5)::int % 2) * 2 END, 20 FROM u`); err != nil {
		t.Fatal(err)
	}
	_, body = c.do("GET", "/api/v1/turf", "", cookie, "")
	home := int(body["me"].(map[string]any)["districtId"].(float64))
	if home == 2 {
		t.Skip("player already lives in the full district")
	}
	if status, body = c.do("POST", "/api/v1/hideout/district", `{"districtId":2}`, cookie, ""); status != 409 || body["code"] != "DISTRICT_FULL" {
		t.Fatalf("join full district: %d %v", status, body)
	}
}
