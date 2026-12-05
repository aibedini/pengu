package httpapi_test

import (
	"context"
	"testing"
	"time"
)

func TestDistrictWorksDonations(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	a := c.signup("donor-a")
	ctx := context.Background()

	status, body := c.do("GET", "/api/v1/district/works", "", a, "")
	if status != 200 || body["level"].(float64) != 0 || body["nextCost"].(float64) != 2000 {
		t.Fatalf("GET works: %d %v", status, body)
	}
	if status, body := c.do("POST", "/api/v1/district/works/donate", `{"fish":5}`, a, ""); status != 400 {
		t.Fatalf("tiny donation: %d %v", status, body)
	}
	if status, body := c.do("POST", "/api/v1/district/works/donate", `{"fish":999999}`, a, ""); status != 409 || body["code"] != "INSUFFICIENT_RESOURCES" {
		t.Fatalf("donation above stock: %d %v", status, body)
	}
	if _, err := st.ExecForTest(ctx, `UPDATE hideouts SET fish_milli = 6000000`); err != nil {
		t.Fatal(err)
	}
	// 2000 reaches level 1, 3000 more reaches level 2, 500 stays as progress.
	status, body = c.do("POST", "/api/v1/district/works/donate", `{"fish":5500}`, a, "")
	if status != 200 || body["leveledUp"] != true {
		t.Fatalf("donate: %d %v", status, body)
	}
	w := body["works"].(map[string]any)
	if w["level"].(float64) != 2 || w["progress"].(float64) != 500 || w["myFish"].(float64) != 5500 || w["bonusPct"].(float64) != 10 {
		t.Fatalf("works after donation: %v", w)
	}
	if donors := w["topDonors"].([]any); len(donors) != 1 || donors[0].(map[string]any)["username"] != "donor-a" {
		t.Fatalf("top donors: %v", donors)
	}
	time.Sleep(time.Second)
	_, body = c.do("GET", "/api/v1/hideout", "", a, "")
	if fish := goodAmount(t, body, "fish"); fish > 500+300+1 { // 500 left + Patron reward
		t.Fatalf("fish not paid: %d", fish)
	}
	var n int
	if err := st.Pool().QueryRow(ctx, `SELECT count(*) FROM player_achievements WHERE key = 'patron'`).Scan(&n); err != nil || n != 1 {
		t.Fatalf("patron unlocked %d times (%v)", n, err)
	}
}
