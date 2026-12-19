package httpapi_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"pengu/internal/config"
	"pengu/internal/httpapi"
	"pengu/internal/store"
)

type penguinClient struct {
	t      *testing.T
	server *httptest.Server
	http   *http.Client
}

func newPenguinClient(t *testing.T, st *store.Store) *penguinClient {
	t.Helper()
	return newPenguinClientWith(t, st, nil)
}

// newPenguinClientWith lets a test change the config before the server starts.
func newPenguinClientWith(t *testing.T, st *store.Store, tweak func(*config.Config)) *penguinClient {
	t.Helper()
	cfg := config.Config{
		AppEnv:           "development",
		SessionTTL:       168 * time.Hour,
		MaxActivePlayers: 1000,
		GameTimezone:     "UTC",
		LoadoutLockTime:  "23:55",
		FightTime:        "00:00",
		CoinValueToman:   1000,
		TurfStakeCoins:   20,
		// A long cooldown so the turf test can see it refuse a second move.
		DistrictMoveCooldown: 168 * time.Hour,
	}
	if tweak != nil {
		tweak(&cfg)
	}
	srv := httptest.NewServer(httpapi.NewServer(cfg, st).Router())
	t.Cleanup(srv.Close)
	return &penguinClient{t: t, server: srv, http: &http.Client{}}
}

func (c *penguinClient) do(method, path, body, cookie, idemKey string) (int, map[string]any) {
	c.t.Helper()
	var req *http.Request
	var err error
	if body != "" {
		req, err = http.NewRequest(method, c.server.URL+path, strings.NewReader(body))
	} else {
		req, err = http.NewRequest(method, c.server.URL+path, nil)
	}
	if err != nil {
		c.t.Fatalf("build request: %v", err)
	}
	req.Header.Set("Content-Type", "application/json")
	if cookie != "" {
		req.Header.Set("Cookie", cookie)
	}
	if idemKey != "" {
		req.Header.Set("Idempotency-Key", idemKey)
	}
	resp, err := c.http.Do(req)
	if err != nil {
		c.t.Fatalf("%s %s: %v", method, path, err)
	}
	defer resp.Body.Close()
	var out map[string]any
	_ = json.NewDecoder(resp.Body).Decode(&out)
	return resp.StatusCode, out
}

// signup registers a user and returns its session cookie value.
func (c *penguinClient) signup(username string) string {
	c.t.Helper()
	return c.signupWithReferral(username, "")
}

// signupWithReferral registers a user with an optional referral code.
func (c *penguinClient) signupWithReferral(username, referralCode string) string {
	c.t.Helper()
	body := fmt.Sprintf(`{"username":%q,"password":"integration-secret"}`, username)
	if referralCode != "" {
		body = fmt.Sprintf(`{"username":%q,"password":"integration-secret","referralCode":%q}`, username, referralCode)
	}
	req, err := http.NewRequest("POST", c.server.URL+"/api/v1/auth/signup", strings.NewReader(body))
	if err != nil {
		c.t.Fatalf("build signup: %v", err)
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		c.t.Fatalf("signup %s: %v", username, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 201 {
		c.t.Fatalf("signup %s: status %d", username, resp.StatusCode)
	}
	for _, ck := range resp.Cookies() {
		if ck.Name == "pengu_session" {
			return "pengu_session=" + ck.Value
		}
	}
	c.t.Fatalf("signup %s: no session cookie", username)
	return ""
}

// findInventoryID returns the inventory row id for the given slot/rarity
// from a decoded PenguinResponse inventory array.
func findInventoryID(t *testing.T, body map[string]any, slot string) string {
	t.Helper()
	for _, raw := range body["inventory"].([]any) {
		item := raw.(map[string]any)
		if item["slot"] == slot {
			return item["id"].(string)
		}
	}
	t.Fatalf("no inventory item in slot %s: %v", slot, body["inventory"])
	return ""
}

func TestPenguinSlice(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookieA := c.signup("penguin-a")

	// --- signup granted starter inventory + base stats ---
	status, body := c.do("GET", "/api/v1/penguin", "", cookieA, "")
	if status != 200 {
		t.Fatalf("GET /penguin: %d %v", status, body)
	}
	stats := body["stats"].(map[string]any)
	if stats["level"].(float64) != 1 || stats["power"].(float64) != 5 ||
		stats["guard"].(float64) != 5 || stats["speed"].(float64) != 5 ||
		stats["tactics"].(float64) != 5 || stats["combatRating"].(float64) != 20 {
		t.Fatalf("base stats wrong: %v", stats)
	}
	inventory := body["inventory"].([]any)
	if len(inventory) != 3 {
		t.Fatalf("starter inventory: got %d items, want 3 COMMON", len(inventory))
	}
	for _, raw := range inventory {
		item := raw.(map[string]any)
		if item["rarity"] != "COMMON" || item["equipped"] != false {
			t.Fatalf("starter item wrong: %v", item)
		}
	}
	layers := body["layers"].([]any)
	if len(layers) != 3 {
		t.Fatalf("layers: got %d, want 3 (HEAD/BODY/GADGET)", len(layers))
	}
	for _, raw := range layers {
		layer := raw.(map[string]any)
		if layer["itemName"] != nil || layer["slot"] == "TACTIC" {
			t.Fatalf("fresh loadout layer should be empty: %v", layer)
		}
	}
	if body["loadoutLocked"] != false {
		t.Fatalf("loadoutLocked: %v", body["loadoutLocked"])
	}

	headID := findInventoryID(t, body, "HEAD")
	bodyID := findInventoryID(t, body, "BODY")

	// --- Idempotency-Key required ---
	status, resp := c.do("PUT", "/api/v1/penguin/loadout", `{"headItemId":"`+headID+`"}`, cookieA, "")
	if status != 400 || resp["code"] == nil {
		t.Fatalf("PUT without Idempotency-Key: %d %v", status, resp)
	}

	// --- equip owned item ---
	status, body = c.do("PUT", "/api/v1/penguin/loadout", `{"headItemId":"`+headID+`"}`, cookieA, "idem-equip-1")
	if status != 200 {
		t.Fatalf("equip head: %d %v", status, body)
	}
	stats = body["stats"].(map[string]any)
	// Frost Helm: +2 power, +3 guard, +0 speed, +1 tactics.
	if stats["power"].(float64) != 7 || stats["guard"].(float64) != 8 ||
		stats["speed"].(float64) != 5 || stats["tactics"].(float64) != 6 {
		t.Fatalf("stats after equip: %v", stats)
	}
	if stats["combatRating"].(float64) != 26 {
		t.Fatalf("combatRating after equip: %v", stats["combatRating"])
	}
	for _, raw := range body["layers"].([]any) {
		layer := raw.(map[string]any)
		if layer["slot"] == "HEAD" {
			if layer["itemName"] != "Frost Helm" || layer["assetUrl"] != "/assets/equipment/head/frost-helm.svg" {
				t.Fatalf("HEAD layer after equip: %v", layer)
			}
		}
	}
	for _, raw := range body["inventory"].([]any) {
		item := raw.(map[string]any)
		if item["id"] == headID && item["equipped"] != true {
			t.Fatalf("equipped flag not set: %v", item)
		}
	}

	// --- partial update preserves already equipped slots ---
	status, body = c.do("PUT", "/api/v1/penguin/loadout", `{"bodyItemId":"`+bodyID+`"}`, cookieA, "idem-equip-body")
	if status != 200 {
		t.Fatalf("equip body: %d %v", status, body)
	}
	equipped := map[string]bool{}
	for _, raw := range body["inventory"].([]any) {
		item := raw.(map[string]any)
		equipped[item["id"].(string)] = item["equipped"].(bool)
	}
	if !equipped[headID] || !equipped[bodyID] {
		t.Fatalf("partial body update cleared another slot: head=%v body=%v", equipped[headID], equipped[bodyID])
	}

	// Explicit null clears only the requested slot.
	status, body = c.do("PUT", "/api/v1/penguin/loadout", `{"bodyItemId":null}`, cookieA, "idem-clear-body")
	if status != 200 {
		t.Fatalf("unequip body: %d %v", status, body)
	}
	equipped = map[string]bool{}
	for _, raw := range body["inventory"].([]any) {
		item := raw.(map[string]any)
		equipped[item["id"].(string)] = item["equipped"].(bool)
	}
	if !equipped[headID] || equipped[bodyID] {
		t.Fatalf("explicit null changed the wrong slots: head=%v body=%v", equipped[headID], equipped[bodyID])
	}

	// --- wrong slot -> 400 ---
	status, resp = c.do("PUT", "/api/v1/penguin/loadout", `{"tacticItemId":"`+headID+`"}`, cookieA, "idem-wrong-slot")
	if status != 400 || resp["code"] == nil {
		t.Fatalf("wrong slot: %d %v", status, resp)
	}
	status, resp = c.do("PUT", "/api/v1/penguin/loadout", `{"headItemId":"`+bodyID+`"}`, cookieA, "idem-wrong-slot2")
	if status != 400 {
		t.Fatalf("body item into head slot: %d %v", status, resp)
	}

	// --- malformed uuid -> 400 ---
	status, resp = c.do("PUT", "/api/v1/penguin/loadout", `{"headItemId":"not-a-uuid"}`, cookieA, "idem-bad-uuid")
	if status != 400 {
		t.Fatalf("malformed uuid: %d %v", status, resp)
	}

	// --- someone else's inventory item -> 404 ---
	cookieB := c.signup("penguin-b")
	_, bodyB := c.do("GET", "/api/v1/penguin", "", cookieB, "")
	otherHeadID := findInventoryID(t, bodyB, "HEAD")
	status, resp = c.do("PUT", "/api/v1/penguin/loadout", `{"headItemId":"`+otherHeadID+`"}`, cookieA, "idem-foreign")
	if status != 404 || resp["code"] == nil {
		t.Fatalf("foreign item: %d %v", status, resp)
	}

	// --- loadout lock for today -> 409 ---
	if _, err := st.ExecForTest(t.Context(),
		`INSERT INTO loadout_locks (user_id, locked_for)
		 SELECT id, CURRENT_DATE FROM users WHERE username = 'penguin-a'`); err != nil {
		t.Fatalf("insert loadout lock: %v", err)
	}
	status, resp = c.do("PUT", "/api/v1/penguin/loadout", `{"headItemId":null}`, cookieA, "idem-locked")
	if status != 409 || resp["code"] != "LOADOUT_LOCKED" {
		t.Fatalf("locked loadout: %d %v", status, resp)
	}
	_, body = c.do("GET", "/api/v1/penguin", "", cookieA, "")
	if body["loadoutLocked"] != true {
		t.Fatalf("loadoutLocked after lock row: %v", body["loadoutLocked"])
	}
}

func TestLeaderboardStreakQueries(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookieA := c.signup("streak-a")
	c.signup("streak-b")

	// Leaderboard queries only include ACTIVE players (capacity-gated
	// admission), so promote the test users before asserting streak ranking.
	if _, err := st.ExecForTest(t.Context(),
		`UPDATE admissions SET status='ACTIVE' WHERE user_id IN (SELECT id FROM users WHERE username IN ('streak-a','streak-b'))`); err != nil {
		t.Fatalf("activate leaderboard users: %v", err)
	}

	for i, result := range []string{"LOSS", "WIN", "WIN"} {
		opponentResult := "WIN"
		if result == "WIN" {
			opponentResult = "LOSS"
		}
		if _, err := st.ExecForTest(t.Context(),
			`WITH created AS (
			   INSERT INTO fights (night, config_version, seed, status, settled_at)
			   VALUES (CURRENT_DATE - (3 - $1::int), 'leaderboard-test', $1, 'SETTLED', now() - ((2 - $1::int) * interval '1 minute'))
			   RETURNING id
			 )
			 INSERT INTO fight_players (fight_id, user_id, side, result)
			 SELECT created.id, u.id, 'PLAYER', $2 FROM created JOIN users u ON u.username = 'streak-a'
			 UNION ALL
			 SELECT created.id, u.id, 'OPPONENT', $3 FROM created JOIN users u ON u.username = 'streak-b'`,
			i, result, opponentResult,
		); err != nil {
			t.Fatalf("insert leaderboard fight %d: %v", i, err)
		}
	}

	status, body := c.do("GET", "/api/v1/leaderboard?period=streak", "", "", "")
	if status != http.StatusOK {
		t.Fatalf("GET streak leaderboard: %d %v", status, body)
	}
	entries := body["entries"].([]any)
	if len(entries) == 0 {
		t.Fatal("streak leaderboard is empty")
	}
	first := entries[0].(map[string]any)
	if first["username"] != "streak-a" || first["streak"].(float64) != 2 {
		t.Fatalf("unexpected streak leader: %v", first)
	}

	status, body = c.do("GET", "/api/v1/leaderboard/me?period=streak", "", cookieA, "")
	if status != http.StatusOK || body["rank"].(float64) != 1 || body["streak"].(float64) != 2 {
		t.Fatalf("GET my streak rank: %d %v", status, body)
	}
}
