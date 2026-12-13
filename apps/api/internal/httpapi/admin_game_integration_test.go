package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	adminsvc "pengu/internal/admin"
	"pengu/internal/httpapi"
	"pengu/internal/store"
)

func adminCaller(t *testing.T, st *store.Store, role string) func(method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	router, token := provisionAdminSessionOn(t, st, role)
	return func(method, path, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.AddCookie(&http.Cookie{Name: httpapi.AdminSessionCookieName, Value: token})
		rr := httptest.NewRecorder()
		router.ServeHTTP(rr, req)
		return rr
	}
}

func userID(t *testing.T, st *store.Store, username string) string {
	t.Helper()
	var id string
	if err := st.Pool().QueryRow(context.Background(), `SELECT id::text FROM users WHERE username = $1`, username).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func auditCount(t *testing.T, st *store.Store, action string) int {
	t.Helper()
	var n int
	_ = st.Pool().QueryRow(context.Background(), `SELECT count(*) FROM admin_audit_events WHERE action = $1`, action).Scan(&n)
	return n
}

func TestAdminGameSanctionsAndModeration(t *testing.T) {
	ctx := context.Background()
	st := newTestStore(t)
	gm := adminCaller(t, st, adminsvc.RoleGameMaster)
	mod := adminCaller(t, st, adminsvc.RoleModerator)
	support := adminCaller(t, st, adminsvc.RoleSupport)

	c := newPenguinClient(t, st)
	bad := c.signup("rude-penguin")
	friend := c.signup("kind-penguin")
	c.do("GET", "/api/v1/hideout", "", bad, "")
	c.do("GET", "/api/v1/hideout", "", friend, "")
	badID := userID(t, st, "rude-penguin")

	// The role matrix comes from the server.
	if rr := support("GET", "/admin/v1/roles", ""); rr.Code != 200 || !strings.Contains(rr.Body.String(), "GAME_MASTER") {
		t.Fatalf("roles: %d %s", rr.Code, rr.Body.String())
	}
	// Support can look but not act.
	if rr := support("GET", "/admin/v1/users/"+badID+"/game", ""); rr.Code != 200 {
		t.Fatalf("support view game: %d %s", rr.Code, rr.Body.String())
	}
	if rr := support("POST", "/admin/v1/users/"+badID+"/sanctions", `{"kind":"MUTE","hours":1,"reason":"spam in chat"}`); rr.Code != 403 {
		t.Fatalf("support mute: %d", rr.Code)
	}

	// A message to moderate.
	if status, body := c.do("POST", "/api/v1/messages/kind-penguin", `{"body":"you are a loser"}`, bad, ""); status != 201 {
		t.Fatalf("dm: %d %v", status, body)
	}

	// Moderator: may mute for a day, may not ban, may not mute forever.
	if rr := mod("POST", "/admin/v1/users/"+badID+"/sanctions", `{"kind":"BAN","hours":24,"reason":"insults"}`); rr.Code != 403 {
		t.Fatalf("moderator ban: %d", rr.Code)
	}
	if rr := mod("POST", "/admin/v1/users/"+badID+"/sanctions", `{"kind":"MUTE","hours":0,"reason":"insults"}`); rr.Code != 403 {
		t.Fatalf("moderator permanent mute: %d", rr.Code)
	}
	if rr := mod("POST", "/admin/v1/users/"+badID+"/sanctions", `{"kind":"MUTE","hours":24,"reason":"no"}`); rr.Code != 400 {
		t.Fatalf("short reason: %d", rr.Code)
	}
	rr := mod("POST", "/admin/v1/users/"+badID+"/sanctions", `{"kind":"MUTE","hours":24,"publicNote":"be kind","reason":"insults in DMs"}`)
	if rr.Code != 201 {
		t.Fatalf("mute: %d %s", rr.Code, rr.Body.String())
	}
	var muteResp struct{ ID string }
	_ = json.Unmarshal(rr.Body.Bytes(), &muteResp)
	if status, body := c.do("POST", "/api/v1/messages/kind-penguin", `{"body":"again"}`, bad, ""); status != 403 || body["code"] != "MUTED" {
		t.Fatalf("muted dm: %d %v", status, body)
	}
	if status, _ := c.do("POST", "/api/v1/district-chat", `{"body":"hello all"}`, bad, ""); status != 403 {
		t.Fatalf("muted district chat: %d", status)
	}

	// The moderator finds the message and removes it.
	rr = mod("GET", "/admin/v1/moderation/messages?q=loser", "")
	var list struct {
		Items []struct {
			Channel string
			ID      float64
		}
	}
	_ = json.Unmarshal(rr.Body.Bytes(), &list)
	if rr.Code != 200 || len(list.Items) != 1 || list.Items[0].Channel != "dm" {
		t.Fatalf("messages: %d %s", rr.Code, rr.Body.String())
	}
	if rr := mod("POST", "/admin/v1/moderation/messages/dm/"+jsonNum(list.Items[0].ID)+"/remove", `{"reason":"insult"}`); rr.Code != 204 {
		t.Fatalf("remove: %d %s", rr.Code, rr.Body.String())
	}
	var left int
	_ = st.Pool().QueryRow(ctx, `SELECT count(*) FROM messages`).Scan(&left)
	if left != 0 || auditCount(t, st, "ADMIN_REMOVE_MESSAGE") != 1 {
		t.Fatalf("message not removed or not audited: %d", left)
	}

	// Lift the mute: messages work again.
	if rr := mod("POST", "/admin/v1/sanctions/"+muteResp.ID+"/lift", `{"reason":"apologised"}`); rr.Code != 204 {
		t.Fatalf("lift: %d %s", rr.Code, rr.Body.String())
	}
	if status, _ := c.do("POST", "/api/v1/messages/kind-penguin", `{"body":"sorry"}`, bad, ""); status != 201 {
		t.Fatalf("after lift: %d", status)
	}

	// Game master bans: every request is refused and the player is signed out.
	rr = gm("POST", "/admin/v1/users/"+badID+"/sanctions", `{"kind":"BAN","hours":48,"reason":"repeated insults"}`)
	if rr.Code != 201 {
		t.Fatalf("ban: %d %s", rr.Code, rr.Body.String())
	}
	if status, _ := c.do("GET", "/api/v1/hideout", "", bad, ""); status != 401 && status != 403 {
		t.Fatalf("banned player still in: %d", status)
	}
	var sessions int
	_ = st.Pool().QueryRow(ctx, `SELECT count(*) FROM sessions WHERE user_id = $1`, badID).Scan(&sessions)
	if sessions != 0 {
		t.Fatalf("ban kept %d sessions", sessions)
	}
	if ids, _ := st.ListActivePlayerIDs(ctx); contains(ids, badID) {
		t.Fatal("banned player still in tonight's fight list")
	}
	if rr := gm("GET", "/admin/v1/sanctions?active=1", ""); rr.Code != 200 || !strings.Contains(rr.Body.String(), `"kind": "BAN"`) && !strings.Contains(rr.Body.String(), `"kind":"BAN"`) {
		t.Fatalf("active sanctions: %s", rr.Body.String())
	}
	for _, a := range []string{"ADMIN_MUTE_PLAYER", "ADMIN_UNMUTE_PLAYER", "ADMIN_BAN_PLAYER"} {
		if auditCount(t, st, a) != 1 {
			t.Fatalf("missing audit %s", a)
		}
	}
}

func TestAdminGameMasterTools(t *testing.T) {
	ctx := context.Background()
	st := newTestStore(t)
	gm := adminCaller(t, st, adminsvc.RoleGameMaster)
	ro := adminCaller(t, st, adminsvc.RoleReadOnly)
	c := newPenguinClient(t, st)
	p := c.signup("gm-target")
	c.do("GET", "/api/v1/hideout", "", p, "")
	id := userID(t, st, "gm-target")

	fish := func() int64 {
		var f int64
		_ = st.Pool().QueryRow(ctx, `SELECT sum(fish_milli) / 1000 FROM hideouts WHERE user_id = $1`, id).Scan(&f)
		return f
	}
	before := fish()
	if rr := ro("POST", "/admin/v1/users/"+id+"/goods", `{"goods":{"fish":100},"reason":"compensation"}`); rr.Code != 403 {
		t.Fatalf("read-only grant: %d", rr.Code)
	}
	if rr := gm("POST", "/admin/v1/users/"+id+"/goods", `{"goods":{"coins":100},"reason":"compensation"}`); rr.Code != 400 {
		t.Fatalf("coins are not goods: %d", rr.Code)
	}
	if rr := gm("POST", "/admin/v1/users/"+id+"/goods", `{"goods":{"fish":100,"ice":5},"reason":"server outage compensation"}`); rr.Code != 204 {
		t.Fatalf("grant: %d %s", rr.Code, rr.Body.String())
	}
	if got := fish(); got < before+100 {
		t.Fatalf("fish %d -> %d", before, got)
	}
	if rr := gm("POST", "/admin/v1/users/"+id+"/goods", `{"goods":{"pearls":-999999},"reason":"take too much"}`); rr.Code != 409 {
		t.Fatalf("over-take: %d", rr.Code)
	}

	// Jail: put the player in, release them.
	_, _ = st.Pool().Exec(ctx, `INSERT INTO player_crime (user_id, heat, jail_until) VALUES ($1, 80, now() + interval '1 hour')
		ON CONFLICT (user_id) DO UPDATE SET heat = 80, jail_until = now() + interval '1 hour'`, id)
	if rr := gm("GET", "/admin/v1/game/jail", ""); !strings.Contains(rr.Body.String(), "gm-target") {
		t.Fatalf("jail list: %s", rr.Body.String())
	}
	if rr := gm("POST", "/admin/v1/users/"+id+"/jail/release", `{"reason":"wrongly jailed by bug"}`); rr.Code != 204 {
		t.Fatalf("release: %d %s", rr.Code, rr.Body.String())
	}
	if rr := gm("POST", "/admin/v1/users/"+id+"/jail/release", `{"reason":"wrongly jailed by bug"}`); rr.Code != 409 {
		t.Fatalf("second release: %d", rr.Code)
	}
	if rr := gm("POST", "/admin/v1/users/"+id+"/heat/reset", `{"reason":"bug compensation"}`); rr.Code != 204 {
		t.Fatalf("heat: %d", rr.Code)
	}

	// Rename.
	if rr := gm("POST", "/admin/v1/users/"+id+"/rename", `{"username":"Penguin-123","reason":"offensive name"}`); rr.Code != 204 {
		t.Fatalf("rename: %d %s", rr.Code, rr.Body.String())
	}
	if userID(t, st, "Penguin-123") != id {
		t.Fatal("rename did not stick")
	}

	// Overview, districts, season and the player's game profile answer.
	for _, path := range []string{"/admin/v1/game/overview", "/admin/v1/game/districts", "/admin/v1/game/families", "/admin/v1/game/bounties", "/admin/v1/game/heists", "/admin/v1/game/season", "/admin/v1/users/" + id + "/game", "/admin/v1/audit?q=ADMIN_GOODS"} {
		if rr := ro("GET", path, ""); rr.Code != 200 {
			t.Fatalf("%s: %d %s", path, rr.Code, rr.Body.String())
		}
	}
	if rr := ro("GET", "/admin/v1/audit?q=ADMIN_GOODS", ""); !strings.Contains(rr.Body.String(), "server outage compensation") {
		t.Fatalf("audit filter: %s", rr.Body.String())
	}

	// Tours.
	if rr := gm("POST", "/admin/v1/auth/tours", `{"tour":"welcome"}`); rr.Code != 204 {
		t.Fatalf("tour: %d", rr.Code)
	}
	if rr := gm("GET", "/admin/v1/auth/tours", ""); !strings.Contains(rr.Body.String(), "welcome") {
		t.Fatalf("tours: %s", rr.Body.String())
	}
	if rr := gm("DELETE", "/admin/v1/auth/tours", ""); rr.Code != 204 {
		t.Fatalf("reset tours: %d", rr.Code)
	}
	for _, a := range []string{"ADMIN_GOODS_ADJUST", "ADMIN_JAIL_RELEASE", "ADMIN_HEAT_RESET", "ADMIN_RENAME_PLAYER"} {
		if auditCount(t, st, a) != 1 {
			t.Fatalf("missing audit %s", a)
		}
	}
}

func TestAdminFamilyAndBountyTools(t *testing.T) {
	ctx := context.Background()
	st := newTestStore(t)
	gm := adminCaller(t, st, adminsvc.RoleGameMaster)
	c := newPenguinClient(t, st)
	boss := c.signup("fam-boss")
	member := c.signup("fam-member")
	c.do("GET", "/api/v1/hideout", "", boss, "")
	c.do("GET", "/api/v1/hideout", "", member, "")
	bossID, memberID := userID(t, st, "fam-boss"), userID(t, st, "fam-member")

	var fid string
	if err := st.Pool().QueryRow(ctx, `INSERT INTO families (name, tag, district_id) SELECT 'Cold Hands', 'CH', district_id FROM hideouts WHERE user_id = $1 LIMIT 1 RETURNING id::text`, bossID).Scan(&fid); err != nil {
		t.Fatal(err)
	}
	_, _ = st.Pool().Exec(ctx, `INSERT INTO family_members (user_id, family_id, role) VALUES ($1, $3, 'BOSS'), ($2, $3, 'MEMBER')`, bossID, memberID, fid)

	if rr := gm("GET", "/admin/v1/game/families/"+fid, ""); rr.Code != 200 || !strings.Contains(rr.Body.String(), "fam-member") {
		t.Fatalf("family: %d %s", rr.Code, rr.Body.String())
	}
	if rr := gm("POST", "/admin/v1/game/families/"+fid+"/edit", `{"name":"Warm Hearts","motto":"be nice","reason":"rude name"}`); rr.Code != 204 {
		t.Fatalf("edit: %d %s", rr.Code, rr.Body.String())
	}
	if rr := gm("POST", "/admin/v1/game/families/"+fid+"/kick", `{"userId":"`+bossID+`","reason":"testing boss"}`); rr.Code != 409 {
		t.Fatalf("kick boss: %d", rr.Code)
	}
	if rr := gm("POST", "/admin/v1/game/families/"+fid+"/boss", `{"userId":"`+memberID+`","reason":"old boss left the game"}`); rr.Code != 204 {
		t.Fatalf("boss: %d %s", rr.Code, rr.Body.String())
	}
	if rr := gm("POST", "/admin/v1/game/families/"+fid+"/kick", `{"userId":"`+bossID+`","reason":"inactive"}`); rr.Code != 204 {
		t.Fatalf("kick old boss: %d %s", rr.Code, rr.Body.String())
	}
	var members int
	_ = st.Pool().QueryRow(ctx, `SELECT count(*) FROM family_members WHERE family_id = $1`, fid).Scan(&members)
	if members != 1 {
		t.Fatalf("members %d", members)
	}

	// Bounty cancel refunds the placer.
	fish := func() int64 {
		var f int64
		_ = st.Pool().QueryRow(ctx, `SELECT sum(fish_milli) / 1000 FROM hideouts WHERE user_id = $1`, bossID).Scan(&f)
		return f
	}
	before := fish()
	var bid string
	if err := st.Pool().QueryRow(ctx, `INSERT INTO bounties (placer_id, target_id, fish, expires_at) VALUES ($1, $2, 200, now() + interval '1 day') RETURNING id::text`, bossID, memberID).Scan(&bid); err != nil {
		t.Fatal(err)
	}
	if rr := gm("POST", "/admin/v1/game/bounties/"+bid+"/cancel", `{"reason":"placed on a friend by mistake"}`); rr.Code != 204 {
		t.Fatalf("cancel bounty: %d %s", rr.Code, rr.Body.String())
	}
	if got := fish(); got < before+200 {
		t.Fatalf("refund: %d -> %d", before, got)
	}
	if rr := gm("POST", "/admin/v1/game/bounties/"+bid+"/cancel", `{"reason":"again"}`); rr.Code != 409 {
		t.Fatalf("cancel twice: %d", rr.Code)
	}
}

func jsonNum(f float64) string {
	b, _ := json.Marshal(int64(f))
	return string(b)
}

func contains(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}
