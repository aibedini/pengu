package httpapi_test

import (
	"context"
	"testing"
	"time"

	"pengu/internal/config"
	"pengu/internal/notify"
)

func TestExpeditions(t *testing.T) {
	ctx := context.Background()
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	a := c.signup("exp-a")
	c.do("GET", "/api/v1/hideout", "", a, "")

	status, e := c.do("GET", "/api/v1/expeditions", "", a, "")
	if status != 200 || e["current"] != nil || len(e["destinations"].([]any)) != 4 {
		t.Fatalf("list: %d %v", status, e)
	}
	if status, body := c.do("POST", "/api/v1/expeditions", `{"dest":"north_pole"}`, a, ""); status != 403 {
		t.Fatalf("locked trip: %d %v", status, body)
	}
	time.Sleep(600 * time.Millisecond)
	status, e = c.do("POST", "/api/v1/expeditions", `{"dest":"harbor"}`, a, "")
	cur, _ := e["current"].(map[string]any)
	if status != 200 || cur == nil || cur["reward"] != nil || cur["back"] != false {
		t.Fatalf("start: %d %v", status, e)
	}
	time.Sleep(600 * time.Millisecond)
	if status, body := c.do("POST", "/api/v1/expeditions", `{"dest":"harbor"}`, a, ""); status != 409 || body["code"] != "EXPEDITION_BUSY" {
		t.Fatalf("busy: %d %v", status, body)
	}
	if status, body := c.do("POST", "/api/v1/expeditions/claim", "", a, ""); status != 409 || body["code"] != "NOT_BACK_YET" {
		t.Fatalf("early claim: %d %v", status, body)
	}
	// Back now: the worker tells the player once.
	_, _ = st.Pool().Exec(ctx, `UPDATE expeditions SET ends_at = now() - interval '1 second'`)
	ns := notify.New(st.Pool(), config.Config{})
	if n := ns.ExpeditionsBack(ctx); n != 1 {
		t.Fatalf("back notices: %d", n)
	}
	if n := ns.ExpeditionsBack(ctx); n != 0 {
		t.Fatalf("told twice: %d", n)
	}
	status, body := c.do("POST", "/api/v1/expeditions/claim", "", a, "")
	if status != 200 || body["reward"].(map[string]any)["goods"].(map[string]any)["fish"].(float64) <= 0 {
		t.Fatalf("claim: %d %v", status, body)
	}
	if _, e := c.do("GET", "/api/v1/expeditions", "", a, ""); e["current"] != nil || len(e["history"].([]any)) != 1 {
		t.Fatalf("after claim: %v", e)
	}
}
