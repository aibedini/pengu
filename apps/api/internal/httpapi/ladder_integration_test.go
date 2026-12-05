package httpapi_test

import (
	"context"
	"fmt"
	"testing"
)

func TestStreetSandboxSeason(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookie := c.signup("streeter")
	other := c.signup("ghosty")
	unlockAll(t, st, "ghosty")
	ghostBuild := `{"power":14,"guard":10,"speed":8,"tactics":8,"plan":["RUSH","GUARD","FEINT"],"finisher":"EXCHANGE_6","perks":[]}`
	if status, body := c.do("PUT", "/api/v1/battle/build", ghostBuild, other, "idem-ghost-build"); status != 200 {
		t.Fatalf("ghost build: %d %v", status, body)
	}

	// Street: idempotency key required, 5 tickets a day, then 429.
	if status, _ := c.do("POST", "/api/v1/street/fight", "", cookie, ""); status != 400 {
		t.Fatalf("missing key: %d", status)
	}
	for i := 0; i < 5; i++ {
		status, body := c.do("POST", "/api/v1/street/fight", "", cookie, fmt.Sprintf("idem-street-%d", i))
		if status != 200 {
			t.Fatalf("street %d: %d %v", i, status, body)
		}
		if body["ghost"].(map[string]any)["username"] != "ghosty" || len(body["events"].([]any)) == 0 {
			t.Fatalf("street ghost/events: %v", body)
		}
		if int(body["ticketsLeft"].(float64)) != 4-i {
			t.Fatalf("tickets left: %v", body["ticketsLeft"])
		}
	}
	if status, body := c.do("POST", "/api/v1/street/fight", "", cookie, "idem-street-6"); status != 429 {
		t.Fatalf("6th street fight: %d %v", status, body)
	}
	status, body := c.do("GET", "/api/v1/street", "", cookie, "")
	if status != 200 || body["ticketsLeft"].(float64) != 0 || len(body["recent"].([]any)) != 5 {
		t.Fatalf("street board: %d %v", status, body)
	}
	// Street fights never move coins.
	var coinsTx int
	if err := st.Pool().QueryRow(t.Context(),
		`SELECT count(*) FROM ledger_transactions WHERE reason LIKE 'street%'`).Scan(&coinsTx); err != nil || coinsTx != 0 {
		t.Fatalf("street touched the ledger: %d %v", coinsTx, err)
	}

	// Sandbox: validated build, known dummy.
	sb := `{"dummy":"heavy","build":{"power":10,"guard":10,"speed":10,"tactics":10,"plan":["GUARD","GUARD","GUARD"],"finisher":"EXCHANGE_6","perks":[]}}`
	status, body = c.do("POST", "/api/v1/battle/sandbox", sb, cookie, "")
	if status != 200 || body["runs"].(float64) != 100 {
		t.Fatalf("sandbox: %d %v", status, body)
	}
	if status, _ := c.do("POST", "/api/v1/battle/sandbox", `{"dummy":"ghost","build":{}}`, cookie, ""); status != 400 {
		t.Fatalf("bad dummy: %d", status)
	}

	// Season: a fresh player sits in STREET 3 with 0 points.
	status, body = c.do("GET", "/api/v1/season", "", cookie, "")
	if status != 200 {
		t.Fatalf("season: %d %v", status, body)
	}
	if p := body["placement"].(map[string]any); p["league"] != "STREET" || p["division"].(float64) != 3 {
		t.Fatalf("placement: %v", p)
	}
}

func TestSeasonRewardsCloseAndClaim(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookie := c.signup("season-champ")
	ctx := context.Background()
	if _, err := st.ExecForTest(ctx, `
		INSERT INTO season_standings (season, user_id, points, wins, losses, draws)
		SELECT 1, id, 420, 6, 2, 0 FROM users WHERE username = 'season-champ'`); err != nil {
		t.Fatal(err)
	}
	_, body := c.do("GET", "/api/v1/season", "", cookie, "")
	// Today is in season 1: the preview shows what closing would pay.
	if body["fightsToQualify"].(float64) != 0 || body["ifEndedNow"].(map[string]any)["fish"].(float64) != 312 || len(body["rewardTable"].([]any)) != 5 {
		t.Fatalf("season before close: %v", body)
	}

	paid, err := st.CloseSeason(ctx, 1)
	if err != nil || len(paid) != 1 {
		t.Fatalf("close: %v %v", paid, err)
	}
	if again, err := st.CloseSeason(ctx, 1); err != nil || again != nil {
		t.Fatalf("second close must do nothing: %v %v", again, err)
	}
	_, body = c.do("GET", "/api/v1/season", "", cookie, "")
	rewards := body["rewards"].([]any)
	if len(rewards) != 1 {
		t.Fatalf("rewards: %v", body)
	}
	rw := rewards[0].(map[string]any)
	if rw["league"] != "ALLEY" || rw["fish"].(float64) != 312 || rw["claimedAt"] != nil { // ALLEY 2: 250 x 1.25
		t.Fatalf("reward: %v", rw)
	}
	status, body := c.do("POST", "/api/v1/season/rewards/1/claim", "", cookie, "")
	if status != 200 || body["fish"].(float64) != 312 {
		t.Fatalf("claim: %d %v", status, body)
	}
	if status, body = c.do("POST", "/api/v1/season/rewards/1/claim", "", cookie, ""); status != 409 || body["code"] != "ALREADY_CLAIMED" {
		t.Fatalf("second claim: %d %v", status, body)
	}
}
