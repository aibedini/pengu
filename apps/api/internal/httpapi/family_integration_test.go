package httpapi_test

import (
	"context"
	"testing"
	"time"
)

func TestFamilies(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	ctx := context.Background()
	boss := c.signup("fam-boss")
	kid := c.signup("fam-kid")
	late := c.signup("fam-late")
	for _, ck := range []string{boss, kid, late} {
		c.do("GET", "/api/v1/home", "", ck, "")
	}
	// Everyone in district 1; the boss is level 3.
	if _, err := st.Pool().Exec(ctx, `UPDATE hideouts SET district_id = 1 WHERE user_id IN (SELECT id FROM users WHERE username LIKE 'fam-%')`); err != nil {
		t.Fatal(err)
	}
	if status, body := c.do("POST", "/api/v1/families", `{"name":"Cold Hands","tag":"CH"}`, kid, ""); status != 403 || body["code"] != "LEVEL_TOO_LOW" {
		t.Fatalf("level gate: %d %v", status, body)
	}
	_, _ = st.Pool().Exec(ctx, `UPDATE player_stats SET level = 3, xp = 160 WHERE user_id = (SELECT id FROM users WHERE username = 'fam-boss')`)
	status, body := c.do("POST", "/api/v1/families", `{"name":"Cold Hands","tag":"CH","motto":"یخ نمی‌زنیم"}`, boss, "")
	if status != 201 || body["role"] != "BOSS" {
		t.Fatalf("create: %d %v", status, body)
	}
	fam := body["family"].(map[string]any)
	id := fam["id"].(string)
	if status, body = c.do("POST", "/api/v1/families", `{"name":"Cold Hands","tag":"XX"}`, late, ""); status != 403 && status != 409 {
		t.Fatalf("second create: %d %v", status, body)
	}

	// Open family: join directly.
	if status, body = c.do("POST", "/api/v1/families/"+id+"/join", "", kid, ""); status != 200 || body["joined"] != true {
		t.Fatalf("join: %d %v", status, body)
	}
	// Close it; the late one has to ask.
	c.do("PUT", "/api/v1/family/settings", `{"open":false,"motto":"فقط با دعوت"}`, boss, "")
	if status, body = c.do("POST", "/api/v1/families/"+id+"/join", "", late, ""); status != 200 || body["requested"] != true {
		t.Fatalf("request: %d %v", status, body)
	}
	if status, _ = c.do("POST", "/api/v1/family/requests/fam-late/accept", "", kid, ""); status != 403 {
		t.Fatalf("member accepted: %d", status)
	}
	if status, body = c.do("POST", "/api/v1/family/requests/fam-late/accept", "", boss, ""); status != 200 || len(body["members"].([]any)) != 3 {
		t.Fatalf("accept: %d %v", status, body)
	}

	// Chat.
	if status, _ = c.do("POST", "/api/v1/family/chat", `{"body":"سلام خانواده"}`, kid, ""); status != 201 {
		t.Fatalf("post: %d", status)
	}
	_, body = c.do("GET", "/api/v1/family/chat", "", late, "")
	if msgs := body["messages"].([]any); len(msgs) != 1 || msgs[0].(map[string]any)["from"] != "fam-kid" {
		t.Fatalf("chat: %v", body)
	}

	// Help: the kid builds, asks, the boss helps.
	time.Sleep(2 * time.Second) // let the per-player action limit refill
	if status, body = c.do("POST", "/api/v1/hideout/buildings/1/upgrade", `{"building":"fish_market"}`, kid, ""); status != 200 {
		t.Fatalf("build: %d %v", status, body)
	}
	var before int64
	_ = st.Pool().QueryRow(ctx, `SELECT extract(epoch FROM finishes_at - now())::bigint FROM build_queue b JOIN hideouts h ON h.id = b.hideout_id JOIN users u ON u.id = h.user_id WHERE u.username = 'fam-kid' AND b.status = 'BUILDING'`).Scan(&before)
	if status, body = c.do("POST", "/api/v1/family/help", "", kid, ""); status != 200 {
		t.Fatalf("ask help: %d %v", status, body)
	}
	if status, _ = c.do("POST", "/api/v1/family/help", "", kid, ""); status != 409 {
		t.Fatalf("ask twice: %d", status)
	}
	_, todo := c.do("GET", "/api/v1/todo", "", boss, "")
	found := false
	for _, it := range todo["items"].([]any) {
		if it.(map[string]any)["key"] == "family_help" {
			found = true
		}
	}
	if !found {
		t.Fatalf("family_help not in todo: %v", todo)
	}
	_, mine := c.do("GET", "/api/v1/family", "", boss, "")
	help := mine["help"].([]any)
	if len(help) != 1 {
		t.Fatalf("help list: %v", mine["help"])
	}
	hid := help[0].(map[string]any)["id"].(string)
	if status, body = c.do("POST", "/api/v1/family/help/"+hid, "", kid, ""); status != 403 {
		t.Fatalf("self help: %d %v", status, body)
	}
	status, body = c.do("POST", "/api/v1/family/help/"+hid, "", boss, "")
	if status != 200 || body["cutSeconds"].(float64) < 1 || body["rewardFish"].(float64) != 5 {
		t.Fatalf("help: %d %v", status, body)
	}
	var after int64
	_ = st.Pool().QueryRow(ctx, `SELECT extract(epoch FROM finishes_at - now())::bigint FROM build_queue b JOIN hideouts h ON h.id = b.hideout_id JOIN users u ON u.id = h.user_id WHERE u.username = 'fam-kid' AND b.status IN ('BUILDING','DONE') ORDER BY started_at DESC LIMIT 1`).Scan(&after)
	if after >= before {
		t.Fatalf("build not faster: %d -> %d", before, after)
	}
	if status, _ = c.do("POST", "/api/v1/family/help/"+hid, "", boss, ""); status != 409 {
		t.Fatalf("help twice: %d", status)
	}

	time.Sleep(2 * time.Second)
	// Moving district is refused while in a family.
	if status, body = c.do("POST", "/api/v1/hideout/district", `{"districtId":2}`, kid, ""); status != 409 || body["code"] != "LEAVE_FAMILY_FIRST" {
		t.Fatalf("move: %d %v", status, body)
	}
	// The boss can't leave with members; handing over then leaving works.
	if status, body = c.do("POST", "/api/v1/family/leave", "", boss, ""); status != 409 || body["code"] != "BOSS_MUST_HAND_OVER" {
		t.Fatalf("boss leave: %d %v", status, body)
	}
	if status, _ = c.do("POST", "/api/v1/family/members/fam-kid/role", `{"role":"BOSS"}`, boss, ""); status != 200 {
		t.Fatalf("hand over: %d", status)
	}
	if status, body = c.do("POST", "/api/v1/family/leave", "", boss, ""); status != 200 || body["family"] != nil {
		t.Fatalf("leave: %d %v", status, body)
	}
	_, top := c.do("GET", "/api/v1/families/top", "", late, "")
	if fams := top["families"].([]any); len(fams) != 1 || fams[0].(map[string]any)["members"].(float64) != 2 {
		t.Fatalf("top: %v", top)
	}
}
