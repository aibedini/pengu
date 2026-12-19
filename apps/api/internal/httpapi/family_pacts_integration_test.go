package httpapi_test

import (
	"context"
	"testing"
	"time"
)

func TestFamilyPactsRolesAndBlocks(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	ctx := context.Background()
	a := c.signup("pact-a")
	dip := c.signup("pact-dip")
	b := c.signup("pact-b")
	for _, ck := range []string{a, dip, b} {
		c.do("GET", "/api/v1/home", "", ck, "")
	}
	_, _ = st.Pool().Exec(ctx, `UPDATE hideouts SET district_id = 1 WHERE user_id IN (SELECT id FROM users WHERE username IN ('pact-a', 'pact-dip'))`)
	_, _ = st.Pool().Exec(ctx, `UPDATE hideouts SET district_id = 2 WHERE user_id = (SELECT id FROM users WHERE username = 'pact-b')`)
	_, _ = st.Pool().Exec(ctx, `UPDATE player_stats SET level = 3, xp = 160`)

	_, fa := c.do("POST", "/api/v1/families", `{"name":"North Paws","tag":"NP"}`, a, "")
	_, fb := c.do("POST", "/api/v1/families", `{"name":"South Fins","tag":"SF"}`, b, "")
	idA := fa["family"].(map[string]any)["id"].(string)
	idB := fb["family"].(map[string]any)["id"].(string)
	c.do("POST", "/api/v1/families/"+idA+"/join", "", dip, "")

	// A plain member may not ask for pacts; a diplomat may.
	if status, _ := c.do("POST", "/api/v1/families/"+idB+"/pact", "", dip, ""); status != 403 {
		t.Fatalf("member pact: %d", status)
	}
	if status, body := c.do("POST", "/api/v1/family/members/pact-dip/role", `{"role":"DIPLOMAT"}`, a, ""); status != 200 {
		t.Fatalf("make diplomat: %d %v", status, body)
	}
	status, body := c.do("POST", "/api/v1/families/"+idB+"/pact", "", dip, "")
	if status != 200 || len(body["pacts"].([]any)) != 1 {
		t.Fatalf("propose: %d %v", status, body)
	}
	if status, body := c.do("POST", "/api/v1/families/"+idB+"/pact", "", a, ""); status != 409 || body["code"] != "PACT_EXISTS" {
		t.Fatalf("twice: %d %v", status, body)
	}
	_, mb := c.do("GET", "/api/v1/family", "", b, "")
	p := mb["pacts"].([]any)[0].(map[string]any)
	if p["incoming"] != true || p["status"] != "PENDING" {
		t.Fatalf("incoming pact: %v", p)
	}
	if status, body := c.do("POST", "/api/v1/family/pacts/"+p["id"].(string)+"/accept", "", b, ""); status != 200 {
		t.Fatalf("accept: %d %v", status, body)
	}

	// Allies cannot spy on each other.
	_, _ = st.Pool().Exec(ctx, `UPDATE hideout_buildings SET level = 4 WHERE building = 'headquarters'`)
	_, _ = st.Pool().Exec(ctx, `UPDATE hideouts SET crew_total = 20, crew_lookouts = 5, fish_milli = 1000000`)
	var hideB string
	_ = st.Pool().QueryRow(ctx, `SELECT h.id FROM hideouts h JOIN users u ON u.id = h.user_id WHERE u.username = 'pact-b'`).Scan(&hideB)
	time.Sleep(600 * time.Millisecond)
	if status, body := c.do("POST", "/api/v1/raids/"+hideB+"/scout", "", a, ""); status != 409 || body["code"] != "ALLIED_FAMILY" {
		t.Fatalf("spy on ally: %d %v", status, body)
	}

	// Blocks: last week North Paws won a raid, so it holds 3 blocks.
	_, _ = st.Pool().Exec(ctx, `INSERT INTO raids (attacker_id, attacker_hideout, defender_id, defender_hideout, attack_power, defense_power, won, created_at)
		SELECT ua.id, ha.id, ub.id, hb.id, 10, 10, true, now() - interval '7 days'
		  FROM users ua JOIN hideouts ha ON ha.user_id = ua.id, users ub JOIN hideouts hb ON hb.user_id = ub.id
		 WHERE ua.username = 'pact-a' AND ub.username = 'pact-b'`)
	status, blocks := c.do("GET", "/api/v1/family/blocks", "", dip, "")
	if status != 200 || blocks["held"].(float64) != 3 || len(blocks["blocks"].([]any)) != 6 {
		t.Fatalf("blocks: %d %v", status, blocks)
	}
	if status, body := c.do("POST", "/api/v1/family/blocks/claim", "", dip, ""); status != 200 || body["fish"].(float64) != 180 {
		t.Fatalf("claim: %d %v", status, body)
	}
	if status, body := c.do("POST", "/api/v1/family/blocks/claim", "", dip, ""); status != 409 {
		t.Fatalf("claim twice: %d %v", status, body)
	}
	if status, body := c.do("POST", "/api/v1/family/blocks/claim", "", b, ""); status != 409 || body["code"] != "NO_BLOCKS" {
		t.Fatalf("no blocks: %d %v", status, body)
	}

	// Ending the pact.
	if status, _ := c.do("DELETE", "/api/v1/family/pacts/"+p["id"].(string), "", a, ""); status != 200 {
		t.Fatalf("end: %d", status)
	}
}
