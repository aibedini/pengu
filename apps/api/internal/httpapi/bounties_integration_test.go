package httpapi_test

import (
	"context"
	"testing"
	"time"
)

func TestBounties(t *testing.T) {
	ctx := context.Background()
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	a := c.signup("bty-placer")
	b := c.signup("bty-target")
	h := c.signup("bty-hunter")
	for _, s := range []string{a, b, h} {
		c.do("GET", "/api/v1/hideout", "", s, "")
	}
	// Nobody fought or raided the placer yet: not eligible.
	if status, body := c.do("POST", "/api/v1/bounties", `{"target":"bty-target","fish":100}`, a, ""); status != 409 || body["code"] != "NOT_ELIGIBLE" {
		t.Fatalf("not eligible: %d %v", status, body)
	}
	// The target raided the placer.
	if _, err := st.Pool().Exec(ctx, `
		INSERT INTO raids (attacker_id, attacker_hideout, defender_id, defender_hideout, attack_power, defense_power, won)
		SELECT ua.id, ha.id, ud.id, hd.id, 10, 5, true
		  FROM users ua JOIN hideouts ha ON ha.user_id = ua.id, users ud JOIN hideouts hd ON hd.user_id = ud.id
		 WHERE ua.username = 'bty-target' AND ud.username = 'bty-placer'`); err != nil {
		t.Fatal(err)
	}
	_, _ = st.Pool().Exec(ctx, `UPDATE hideouts SET fish_milli = 5000000 WHERE user_id = (SELECT id FROM users WHERE username = 'bty-placer')`)

	if status, _ := c.do("POST", "/api/v1/bounties", `{"target":"bty-target","fish":20}`, a, ""); status != 400 {
		t.Fatalf("too small: %d", status)
	}
	if status, body := c.do("POST", "/api/v1/bounties", `{"target":"bty-target","fish":200}`, a, ""); status != 200 {
		t.Fatalf("place: %d %v", status, body)
	}
	time.Sleep(600 * time.Millisecond)
	if status, body := c.do("POST", "/api/v1/bounties", `{"target":"bty-target","fish":200}`, a, ""); status != 409 || body["code"] != "ALREADY_PLACED" {
		t.Fatalf("second on same target: %d %v", status, body)
	}
	_, board := c.do("GET", "/api/v1/bounties", "", h, "")
	rows := board["board"].([]any)
	if len(rows) != 1 || rows[0].(map[string]any)["username"] != "bty-target" || rows[0].(map[string]any)["fish"].(float64) != 200 {
		t.Fatalf("board: %v", board)
	}
	// The placer cannot hunt their own bounty; the target cannot hunt themselves.
	if status, _ := c.do("POST", "/api/v1/bounties/bty-target/hunt", "", a, "hunt-own-1"); status != 409 {
		t.Fatalf("placer hunt: %d", status)
	}
	status, res := c.do("POST", "/api/v1/bounties/bty-target/hunt", "", h, "hunt-key-1")
	if status != 200 {
		t.Fatalf("hunt: %d %v", status, res)
	}
	var state string
	var paid int
	_ = st.Pool().QueryRow(ctx, `SELECT status, paid_fish FROM bounties`).Scan(&state, &paid)
	if res["result"] == "WIN" {
		if state != "CLAIMED" || paid != 180 || res["bounty"].(float64) != 180 {
			t.Fatalf("claimed: %s %d %v", state, paid, res)
		}
	} else if state != "OPEN" || res["bounty"].(float64) != 0 {
		t.Fatalf("not won: %s %v", state, res)
	}
	time.Sleep(600 * time.Millisecond)
	if status, _ := c.do("POST", "/api/v1/bounties/bty-target/hunt", "", h, "hunt-key-2"); status != 409 {
		t.Fatalf("second hunt same day: %d", status)
	}

	// An open bounty past its time goes back to the placer.
	if state == "OPEN" {
		_, _ = st.Pool().Exec(ctx, `UPDATE bounties SET expires_at = now() - interval '1 minute'`)
		c.do("GET", "/api/v1/bounties", "", h, "")
		_ = st.Pool().QueryRow(ctx, `SELECT status FROM bounties`).Scan(&state)
		if state != "EXPIRED" {
			t.Fatalf("expire: %s", state)
		}
	}
	_, n := c.do("GET", "/api/v1/notifications", "", b, "")
	found := false
	for _, x := range n["notifications"].([]any) {
		if x.(map[string]any)["kind"] == "bounty_placed" {
			found = true
		}
	}
	if !found {
		t.Fatalf("target not told: %v", n)
	}
}
