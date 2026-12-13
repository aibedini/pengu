package httpapi_test

import (
	"context"
	"testing"
	"time"
)

func TestShareInviteCosmetics(t *testing.T) {
	ctx := context.Background()
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	host := c.signup("inv-host")
	_, me := c.do("GET", "/api/v1/auth/me", "", host, "")
	code := me["referral"].(map[string]any)["code"].(string)
	// A friend signs up with the host's code.
	status, _ := c.do("POST", "/api/v1/auth/signup", `{"username":"inv-friend","password":"password123","referralCode":"`+code+`"}`, "", "")
	if status != 201 && status != 200 {
		t.Fatalf("friend signup: %d", status)
	}
	_, inv := c.do("GET", "/api/v1/invite", "", host, "")
	if len(inv["friends"].([]any)) != 1 || inv["active"].(float64) != 0 || inv["canClaim"] != false {
		t.Fatalf("invite before: %v", inv)
	}
	if status, _ := c.do("POST", "/api/v1/invite/claim", "", host, ""); status != 409 {
		t.Fatalf("empty claim: %d", status)
	}
	// The friend reaches level 10: active, tier 1, both level rewards.
	if _, err := st.Pool().Exec(ctx, `INSERT INTO player_stats (user_id, level, xp) SELECT id, 10, 5000 FROM users WHERE username = 'inv-friend'
		ON CONFLICT (user_id) DO UPDATE SET level = 10`); err != nil {
		t.Fatal(err)
	}
	_, inv = c.do("GET", "/api/v1/invite", "", host, "")
	if inv["active"].(float64) != 1 || inv["claimableFish"].(float64) != 300 {
		t.Fatalf("invite after: %v", inv)
	}
	status, got := c.do("POST", "/api/v1/invite/claim", "", host, "")
	if status != 200 || got["fish"].(float64) != 300 || got["cosmetics"].([]any)[0] != "frame_ice" {
		t.Fatalf("claim: %d %v", status, got)
	}
	time.Sleep(600 * time.Millisecond)
	if status, _ := c.do("POST", "/api/v1/invite/claim", "", host, ""); status != 409 {
		t.Fatalf("second claim: %d", status)
	}
	// Wear the frame; a colour not owned is refused.
	if status, _ := c.do("PUT", "/api/v1/cosmetics/style", `{"frame":"frame_ice","nameColor":""}`, host, ""); status != 200 {
		t.Fatalf("wear: %d", status)
	}
	time.Sleep(600 * time.Millisecond)
	if status, _ := c.do("PUT", "/api/v1/cosmetics/style", `{"frame":"frame_ice","nameColor":"color_vip"}`, host, ""); status != 409 {
		t.Fatalf("not owned: %d", status)
	}
	time.Sleep(600 * time.Millisecond)
	// Share the player card; the public link needs no login.
	status, sh := c.do("POST", "/api/v1/share", `{"kind":"player","id":""}`, host, "")
	if status != 200 {
		t.Fatalf("share: %d %v", status, sh)
	}
	status, card := c.do("GET", "/api/v1/share/"+sh["code"].(string), "", "", "")
	if status != 200 || card["username"] != "inv-host" || card["referralCode"] != code || card["kind"] != "player" {
		t.Fatalf("public card: %d %v", status, card)
	}
	if card["style"].(map[string]any)["frame"] != "frame_ice" {
		t.Fatalf("style on card: %v", card)
	}
	time.Sleep(600 * time.Millisecond)
	if status, _ := c.do("POST", "/api/v1/share", `{"kind":"night","id":"00000000-0000-0000-0000-000000000000"}`, host, ""); status != 404 {
		t.Fatalf("someone else's fight: %d", status)
	}
	if status, _ := c.do("GET", "/api/v1/share/NOPE2345", "", "", ""); status != 404 {
		t.Fatalf("unknown card: %d", status)
	}
}
