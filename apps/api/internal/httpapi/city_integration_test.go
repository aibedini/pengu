package httpapi_test

import (
	"context"
	"sync"
	"testing"
	"time"

	"pengu/internal/city"
)

func resourceAmount(t *testing.T, body map[string]any, key string) int64 {
	t.Helper()
	for _, raw := range body["resources"].([]any) {
		r := raw.(map[string]any)
		if r["key"] == key {
			return int64(r["amount"].(float64))
		}
	}
	t.Fatalf("no resource %s in %v", key, body["resources"])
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

func TestCityBuildFlow(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookie := c.signup("mayor-a")

	// First visit founds the city: town hall L1, starting ice.
	status, body := c.do("GET", "/api/v1/city", "", cookie, "")
	if status != 200 {
		t.Fatalf("GET /city: %d %v", status, body)
	}
	if buildingLevel(body, city.TownHall) != 1 {
		t.Fatalf("town hall not L1: %v", body["buildings"])
	}
	if ice := resourceAmount(t, body, city.Ice); ice < city.StartingIce {
		t.Fatalf("starting ice %d < %d", ice, city.StartingIce)
	}

	// Build an ice quarry in slot 1: costs 120 ice, one construction at a time.
	status, body = c.do("POST", "/api/v1/city/buildings/1/upgrade", `{"building":"ice_quarry"}`, cookie, "")
	if status != 200 {
		t.Fatalf("upgrade: %d %v", status, body)
	}
	if body["queue"] == nil {
		t.Fatalf("no queue after upgrade: %v", body)
	}
	if ice := resourceAmount(t, body, city.Ice); ice > city.StartingIce-120+1 {
		t.Fatalf("ice not deducted: %d", ice)
	}
	status, body = c.do("POST", "/api/v1/city/buildings/2/upgrade", `{"building":"warehouse"}`, cookie, "")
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
	n, err := city.New(st.Pool()).ProcessDue(ctx, 100)
	if err != nil || n != 1 {
		t.Fatalf("ProcessDue = %d, %v; want 1", n, err)
	}
	if n, _ := city.New(st.Pool()).ProcessDue(ctx, 100); n != 0 {
		t.Fatalf("second ProcessDue completed %d, want 0 (idempotent)", n)
	}
	status, body = c.do("GET", "/api/v1/city", "", cookie, "")
	if status != 200 || buildingLevel(body, city.IceQuarry) != 1 || body["queue"] != nil {
		t.Fatalf("after completion: %d quarry=%d queue=%v", status, buildingLevel(body, city.IceQuarry), body["queue"])
	}
	for _, r := range body["resources"].([]any) {
		res := r.(map[string]any)
		if res["key"] == city.Ice && int64(res["perHour"].(float64)) != 70 {
			t.Fatalf("ice/h with quarry L1 = %v, want 70", res["perHour"])
		}
	}
	status, body = c.do("POST", "/api/v1/city/buildings/1/upgrade", ``, cookie, "")
	if status != 409 || body["code"] != "REQUIREMENT_NOT_MET" {
		t.Fatalf("quarry L2 with town hall L1: %d %v", status, body)
	}

	// Lazy path: a due build completes on the next read with no worker.
	// (Town hall L2 costs 400 ice; pretend the city saved up for it.)
	if _, err := st.ExecForTest(ctx, `UPDATE cities SET ice_milli = 1000000`); err != nil {
		t.Fatal(err)
	}
	status, body = c.do("POST", "/api/v1/city/buildings/0/upgrade", ``, cookie, "")
	if status != 200 {
		t.Fatalf("town hall upgrade: %d %v", status, body)
	}
	if _, err := st.ExecForTest(ctx,
		`UPDATE build_queue SET finishes_at = now() - interval '1 second', started_at = now() - interval '1 hour' WHERE status = 'BUILDING'`); err != nil {
		t.Fatal(err)
	}
	status, body = c.do("GET", "/api/v1/city", "", cookie, "")
	if status != 200 || buildingLevel(body, city.TownHall) != 2 {
		t.Fatalf("lazy completion: %d town hall=%d", status, buildingLevel(body, city.TownHall))
	}

	// Invalid intents are rejected server-side. Let the per-user limiter
	// (2/s, burst 5) refill first so these are not answered with 429.
	time.Sleep(3 * time.Second)
	for _, tc := range []struct{ path, body, code string }{
		{"/api/v1/city/buildings/1/upgrade", `{"building":"warehouse"}`, "INVALID_REQUEST"},  // slot holds quarry
		{"/api/v1/city/buildings/3/upgrade", `{"building":"ice_quarry"}`, "INVALID_REQUEST"}, // already built
		{"/api/v1/city/buildings/3/upgrade", `{"building":"town_hall"}`, "INVALID_REQUEST"},
		{"/api/v1/city/buildings/99/upgrade", `{"building":"warehouse"}`, "INVALID_REQUEST"},
		{"/api/v1/city/buildings/3/upgrade", `{"building":"castle"}`, "INVALID_REQUEST"},
	} {
		status, body := c.do("POST", tc.path, tc.body, cookie, "")
		if status != 400 || body["code"] != tc.code {
			t.Errorf("%s %s: %d %v, want 400 %s", tc.path, tc.body, status, body, tc.code)
		}
	}
}

// Concurrent upgrade requests must start exactly one construction and pay
// for it exactly once (the city row lock serialises them).
func TestCityConcurrentUpgradesPayOnce(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookie := c.signup("mayor-race")
	if status, body := c.do("GET", "/api/v1/city", "", cookie, ""); status != 200 {
		t.Fatalf("GET /city: %d %v", status, body)
	}

	var wg sync.WaitGroup
	var mu sync.Mutex
	codes := map[int]int{}
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			status, _ := c.do("POST", "/api/v1/city/buildings/1/upgrade", `{"building":"ice_quarry"}`, cookie, "")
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
	_, body := c.do("GET", "/api/v1/city", "", cookie, "")
	if ice := resourceAmount(t, body, city.Ice); ice > city.StartingIce-120+1 || ice < city.StartingIce-240 {
		t.Fatalf("ice = %d: paid other than once", ice)
	}
}
