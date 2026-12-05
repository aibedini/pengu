package httpapi_test

import (
	"fmt"
	"testing"
)

func TestStreetSandboxSeason(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookie := c.signup("streeter")
	other := c.signup("ghosty")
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
