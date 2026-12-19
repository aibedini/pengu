package httpapi_test

import (
	"context"
	"testing"
	"time"
)

func TestChestAndRankings(t *testing.T) {
	ctx := context.Background()
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	a := c.signup("chest-a")
	b := c.signup("chest-b")
	c.do("GET", "/api/v1/hideout", "", a, "")
	c.do("GET", "/api/v1/hideout", "", b, "")

	status, ch := c.do("GET", "/api/v1/chest", "", a, "")
	if status != 200 || ch["ready"] != true {
		t.Fatalf("chest: %d %v", status, ch)
	}
	status, open := c.do("POST", "/api/v1/chest/open", "", a, "")
	if status != 200 {
		t.Fatalf("open: %d %v", status, open)
	}
	reward := open["reward"].(map[string]any)
	if reward["goods"].(map[string]any)["fish"].(float64) <= 0 {
		t.Fatalf("no fish: %v", reward)
	}
	time.Sleep(600 * time.Millisecond)
	if status, body := c.do("POST", "/api/v1/chest/open", "", a, ""); status != 409 || body["code"] != "CHEST_OPENED" {
		t.Fatalf("second open: %d %v", status, body)
	}
	if _, ch := c.do("GET", "/api/v1/chest", "", a, ""); ch["ready"] != false || ch["today"] == nil {
		t.Fatalf("after open: %v", ch)
	}

	// Builders: b gets a bigger hideout and tops the board.
	_, _ = st.Pool().Exec(ctx, `UPDATE hideout_buildings SET level = 5 WHERE hideout_id IN
		(SELECT h.id FROM hideouts h JOIN users u ON u.id = h.user_id WHERE u.username = 'chest-b')`)
	_, _ = st.Pool().Exec(ctx, `UPDATE admissions SET status = 'ACTIVE'`)
	status, board := c.do("GET", "/api/v1/rankings?board=builders", "", a, "")
	if status != 200 {
		t.Fatalf("builders: %d %v", status, board)
	}
	entries := board["entries"].([]any)
	if len(entries) < 2 || entries[0].(map[string]any)["name"] != "chest-b" || board["me"] == nil {
		t.Fatalf("builders board: %v", board)
	}
	for _, k := range []string{"raiders", "gangs", "boss", "donors", "families"} {
		if status, body := c.do("GET", "/api/v1/rankings?board="+k, "", a, ""); status != 200 {
			t.Fatalf("%s: %d %v", k, status, body)
		}
	}
	if status, _ := c.do("GET", "/api/v1/rankings?board=nope", "", a, ""); status != 400 {
		t.Fatalf("bad board: %d", status)
	}
}
