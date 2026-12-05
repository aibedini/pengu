package httpapi_test

import (
	"context"
	"testing"

	"pengu/internal/store"
)

func TestFightBuildFlow(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookie := c.signup("builder")

	// Default build before anything is saved.
	status, body := c.do("GET", "/api/v1/battle/build", "", cookie, "")
	if status != 200 || body["saved"] != false {
		t.Fatalf("get default: %d %v", status, body)
	}
	if body["perkSlots"].(float64) != 1 {
		t.Fatalf("level 1 perk slots: %v", body["perkSlots"])
	}

	// A brand-new fighter starts with RUSH, GUARD and one finisher.
	if u := body["unlocks"].([]any); len(u) != 2 || u[0].(map[string]any)["unlocked"] != false {
		t.Fatalf("unlocks: %v", u)
	}
	good := `{"power":14,"guard":10,"speed":8,"tactics":8,"plan":["RUSH","GUARD","FEINT"],"finisher":"EXCHANGE_6","perks":["RAGE"]}`
	if status, resp := c.do("PUT", "/api/v1/battle/build", good, cookie, "idem-locked"); status != 400 || resp["code"] != "CARD_LOCKED" {
		t.Fatalf("locked card: %d %v", status, resp)
	}
	unlockAll(t, st, "builder")

	// Idempotency-Key is required.
	if status, _ := c.do("PUT", "/api/v1/battle/build", good, cookie, ""); status != 400 {
		t.Fatalf("missing key: %d", status)
	}
	// Server-side validation: budget, perks over the level's slots, unknown card.
	for name, bad := range map[string]string{
		"budget": `{"power":18,"guard":18,"speed":8,"tactics":8,"plan":["RUSH","GUARD","FEINT"],"finisher":"EXCHANGE_6","perks":[]}`,
		"slots":  `{"power":10,"guard":10,"speed":10,"tactics":10,"plan":["RUSH","GUARD","FEINT"],"finisher":"EXCHANGE_6","perks":["RAGE","WALL"]}`,
		"card":   `{"power":10,"guard":10,"speed":10,"tactics":10,"plan":["RUSH","KICK","FEINT"],"finisher":"EXCHANGE_6","perks":[]}`,
	} {
		if status, resp := c.do("PUT", "/api/v1/battle/build", bad, cookie, "idem-bad-"+name); status != 400 {
			t.Fatalf("%s: %d %v", name, status, resp)
		}
	}

	status, body = c.do("PUT", "/api/v1/battle/build", good, cookie, "idem-build-1")
	if status != 200 || body["saved"] != true {
		t.Fatalf("save: %d %v", status, body)
	}
	b := body["build"].(map[string]any)
	if b["power"].(float64) != 14 || b["finisher"] != "EXCHANGE_6" {
		t.Fatalf("saved build: %v", b)
	}

	// Opponent: nobody paired yet.
	status, body = c.do("GET", "/api/v1/battle/opponent", "", cookie, "")
	if status != 200 || body["status"] != "WAITING" {
		t.Fatalf("opponent before pairing: %d %v", status, body)
	}

	// Build frozen for a night that has not run yet -> 409.
	if _, err := st.ExecForTest(t.Context(),
		`INSERT INTO night_runs (night, locked_at) VALUES (CURRENT_DATE + 1, now());
		 INSERT INTO night_builds (night, user_id, build)
		 SELECT CURRENT_DATE + 1, id, '{}'::jsonb FROM users WHERE username = 'builder'`); err != nil {
		t.Fatalf("freeze build: %v", err)
	}
	if status, resp := c.do("PUT", "/api/v1/battle/build", good, cookie, "idem-build-2"); status != 409 || resp["code"] != "LOADOUT_LOCKED" {
		t.Fatalf("locked: %d %v", status, resp)
	}

	// Someone else's (or a missing) fight is not found.
	if status, _ := c.do("GET", "/api/v1/battle/fights/00000000-0000-0000-0000-000000000000/verify", "", cookie, ""); status != 404 {
		t.Fatalf("verify missing: %d", status)
	}
}

// unlockAll gives a test fighter five street fights so every card and
// finisher is open.
func unlockAll(t *testing.T, st *store.Store, username string) {
	t.Helper()
	if _, err := st.ExecForTest(context.Background(), `
		INSERT INTO street_fights (user_id, ghost_name, day, result, seed, inputs)
		SELECT id, 'balanced', CURRENT_DATE, 'WIN', g, '{}' FROM users, generate_series(1, 5) g WHERE username = $1`, username); err != nil {
		t.Fatal(err)
	}
}
