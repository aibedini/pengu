package httpapi_test

import (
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
