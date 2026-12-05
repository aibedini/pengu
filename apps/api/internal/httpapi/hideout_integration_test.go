package httpapi_test

import (
	"context"
	"sync"
	"testing"
	"time"

	"pengu/internal/hideout"
)

func goodAmount(t *testing.T, body map[string]any, key string) int64 {
	t.Helper()
	for _, raw := range body["goods"].([]any) {
		r := raw.(map[string]any)
		if r["key"] == key {
			return int64(r["amount"].(float64))
		}
	}
	t.Fatalf("no good %s in %v", key, body["goods"])
	return 0
}

func buildingLevel(body map[string]any, key string) int {
	for _, raw := range body["buildings"].([]any) {
		b := raw.(map[string]any)
		if b["building"] == key {
			return int(b["level"].(float64))
		}
	}
	return 0
}

func TestHideoutBuildFlow(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookie := c.signup("mayor-a")

	// First visit founds the city: town hall L1, starting fish.
	status, body := c.do("GET", "/api/v1/hideout", "", cookie, "")
	if status != 200 {
		t.Fatalf("GET /hideout: %d %v", status, body)
	}
	if buildingLevel(body, hideout.Headquarters) != 1 {
		t.Fatalf("headquarters not L1: %v", body["buildings"])
	}
	if fish := goodAmount(t, body, hideout.Fish); fish < hideout.StartingFish {
		t.Fatalf("starting fish %d < %d", fish, hideout.StartingFish)
	}

	// Build a fish market in slot 1: costs 120 fish, one construction at a time.
	status, body = c.do("POST", "/api/v1/hideout/buildings/1/upgrade", `{"building":"fish_market"}`, cookie, "")
	if status != 200 {
		t.Fatalf("upgrade: %d %v", status, body)
	}
	if body["queue"] == nil {
		t.Fatalf("no queue after upgrade: %v", body)
	}
	if fish := goodAmount(t, body, hideout.Fish); fish > hideout.StartingFish-120+1 {
		t.Fatalf("fish not deducted: %d", fish)
	}
	status, body = c.do("POST", "/api/v1/hideout/buildings/2/upgrade", `{"building":"stash_house"}`, cookie, "")
	if status != 409 || body["code"] != "BUILD_QUEUE_BUSY" {
		t.Fatalf("second build: %d %v, want 409 BUILD_QUEUE_BUSY", status, body)
	}

	// Quarry level 2 needs town hall 2.
	ctx := context.Background()
	if _, err := st.ExecForTest(ctx,
		`UPDATE build_queue SET started_at = now() - interval '1 hour', finishes_at = now() - interval '1 second';
		 UPDATE scheduled_events SET due_at = now() - interval '1 second'`); err != nil {
		t.Fatal(err)
	}

	// The worker path completes it for a city nobody is looking at.
	n, err := hideout.New(st.Pool()).ProcessDue(ctx, 100)
	if err != nil || n != 1 {
		t.Fatalf("ProcessDue = %d, %v; want 1", n, err)
	}
	if n, _ := hideout.New(st.Pool()).ProcessDue(ctx, 100); n != 0 {
		t.Fatalf("second ProcessDue completed %d, want 0 (idempotent)", n)
	}
	status, body = c.do("GET", "/api/v1/hideout", "", cookie, "")
	if status != 200 || buildingLevel(body, hideout.FishMarket) != 1 || body["queue"] != nil {
		t.Fatalf("after completion: %d fish_market=%d queue=%v", status, buildingLevel(body, hideout.FishMarket), body["queue"])
	}
	for _, r := range body["goods"].([]any) {
		res := r.(map[string]any)
		if res["key"] == hideout.Fish && int64(res["perHour"].(float64)) != 70 {
			t.Fatalf("fish/h with fish market L1 = %v, want 70", res["perHour"])
		}
	}
	status, body = c.do("POST", "/api/v1/hideout/buildings/1/upgrade", ``, cookie, "")
	if status != 409 || body["code"] != "REQUIREMENT_NOT_MET" {
		t.Fatalf("fish market L2 with headquarters L1: %d %v", status, body)
	}

	// Lazy path: a due build completes on the next read with no worker.
	// (Town hall L2 costs 400 ice; pretend the city saved up for it.)
	if _, err := st.ExecForTest(ctx, `UPDATE hideouts SET fish_milli = 1000000`); err != nil {
		t.Fatal(err)
	}
	status, body = c.do("POST", "/api/v1/hideout/buildings/0/upgrade", ``, cookie, "")
	if status != 200 {
		t.Fatalf("headquarters upgrade: %d %v", status, body)
	}
	if _, err := st.ExecForTest(ctx,
		`UPDATE build_queue SET finishes_at = now() - interval '1 second', started_at = now() - interval '1 hour' WHERE status = 'BUILDING'`); err != nil {
		t.Fatal(err)
	}
	status, body = c.do("GET", "/api/v1/hideout", "", cookie, "")
	if status != 200 || buildingLevel(body, hideout.Headquarters) != 2 {
		t.Fatalf("lazy completion: %d town hall=%d", status, buildingLevel(body, hideout.Headquarters))
	}

	// Invalid intents are rejected server-side. Let the per-user limiter
	// (2/s, burst 5) refill first so these are not answered with 429.
	time.Sleep(3 * time.Second)
	for _, tc := range []struct{ path, body, code string }{
		{"/api/v1/hideout/buildings/1/upgrade", `{"building":"stash_house"}`, "INVALID_REQUEST"}, // slot holds the fish market
		{"/api/v1/hideout/buildings/3/upgrade", `{"building":"fish_market"}`, "INVALID_REQUEST"}, // already built
		{"/api/v1/hideout/buildings/3/upgrade", `{"building":"headquarters"}`, "INVALID_REQUEST"},
		{"/api/v1/hideout/buildings/99/upgrade", `{"building":"stash_house"}`, "INVALID_REQUEST"},
		{"/api/v1/hideout/buildings/3/upgrade", `{"building":"castle"}`, "INVALID_REQUEST"},
	} {
		status, body := c.do("POST", tc.path, tc.body, cookie, "")
		if status != 400 || body["code"] != tc.code {
			t.Errorf("%s %s: %d %v, want 400 %s", tc.path, tc.body, status, body, tc.code)
		}
	}

	// A speakeasy needs fish market 3: it is listed as locked and refused.
	time.Sleep(time.Second) // let the limiter refill
	_, body = c.do("GET", "/api/v1/hideout", "", cookie, "")
	var speakeasy map[string]any
	for _, o := range body["options"].([]any) {
		if m := o.(map[string]any); m["building"] == hideout.Speakeasy {
			speakeasy = m
		}
	}
	if speakeasy == nil || len(speakeasy["missing"].([]any)) != 1 || speakeasy["next"] == nil {
		t.Fatalf("speakeasy option = %v", speakeasy)
	}
	status, body = c.do("POST", "/api/v1/hideout/buildings/4/upgrade", `{"building":"speakeasy"}`, cookie, "")
	if status != 409 || body["code"] != "REQUIREMENT_NOT_MET" {
		t.Fatalf("locked speakeasy: %d %v, want 409 REQUIREMENT_NOT_MET", status, body)
	}
}

// Concurrent upgrade requests must start exactly one construction and pay
// for it exactly once (the city row lock serialises them).
func TestHideoutConcurrentUpgradesPayOnce(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookie := c.signup("mayor-race")
	if status, body := c.do("GET", "/api/v1/hideout", "", cookie, ""); status != 200 {
		t.Fatalf("GET /hideout: %d %v", status, body)
	}

	var wg sync.WaitGroup
	var mu sync.Mutex
	codes := map[int]int{}
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			status, _ := c.do("POST", "/api/v1/hideout/buildings/1/upgrade", `{"building":"fish_market"}`, cookie, "")
			mu.Lock()
			codes[status]++
			mu.Unlock()
		}()
	}
	wg.Wait()
	if codes[200] != 1 {
		t.Fatalf("status counts %v, want exactly one 200", codes)
	}
	var queued int
	if err := st.Pool().QueryRow(context.Background(), `SELECT count(*) FROM build_queue`).Scan(&queued); err != nil {
		t.Fatal(err)
	}
	if queued != 1 {
		t.Fatalf("build_queue rows = %d, want 1", queued)
	}
	_, body := c.do("GET", "/api/v1/hideout", "", cookie, "")
	// The first construction also unlocks the "first_brick" achievement (+100 fish).
	paidOnce := int64(hideout.StartingFish - 120 + 100)
	if fish := goodAmount(t, body, hideout.Fish); fish > paidOnce+1 || fish < paidOnce-120 {
		t.Fatalf("fish = %d: paid other than once", fish)
	}
}

func TestResearchFlow(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookie := c.signup("brains")
	if status, body := c.do("GET", "/api/v1/hideout", "", cookie, ""); status != 200 || len(body["techs"].([]any)) == 0 {
		t.Fatalf("GET /hideout: %d techs=%v", status, body["techs"])
	}

	status, body := c.do("POST", "/api/v1/hideout/research/ledgers", "", cookie, "")
	if status != 409 || body["code"] != "INSUFFICIENT_RESOURCES" {
		t.Fatalf("research without know-how: %d %v", status, body)
	}
	ctx := context.Background()
	if _, err := st.ExecForTest(ctx, `UPDATE hideouts SET knowhow_milli = 100000`); err != nil {
		t.Fatal(err)
	}
	status, body = c.do("POST", "/api/v1/hideout/research/bribery", "", cookie, "")
	if status != 409 || body["code"] != "REQUIREMENT_NOT_MET" {
		t.Fatalf("bribery before ledgers: %d %v", status, body)
	}
	status, body = c.do("POST", "/api/v1/hideout/research/ledgers", "", cookie, "")
	if status != 200 {
		t.Fatalf("research ledgers: %d %v", status, body)
	}
	if kh := body["knowhow"].(map[string]any)["amount"].(float64); kh != 70 {
		t.Fatalf("know-how after ledgers = %v, want 70", kh)
	}
	time.Sleep(time.Second)
	status, body = c.do("POST", "/api/v1/hideout/research/ledgers", "", cookie, "")
	if status != 409 || body["code"] != "REQUIREMENT_NOT_MET" {
		t.Fatalf("ledgers twice: %d %v", status, body)
	}
	status, _ = c.do("POST", "/api/v1/hideout/research/nonsense", "", cookie, "")
	if status != 404 {
		t.Fatalf("unknown tech: %d", status)
	}
	var n int
	if err := st.Pool().QueryRow(ctx, `SELECT count(*) FROM player_achievements WHERE key = 'bright_idea'`).Scan(&n); err != nil || n != 1 {
		t.Fatalf("bright_idea unlocked %d times (%v)", n, err)
	}
}
