package httpapi_test

import (
	"context"
	"testing"
)

func TestTutorialFight(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookie := c.signup("tutorial-kid")
	c.do("GET", "/api/v1/home", "", cookie, "")

	_, todo := c.do("GET", "/api/v1/todo", "", cookie, "")
	if first := todo["items"].([]any)[0].(map[string]any); first["key"] != "tutorial" {
		t.Fatalf("tutorial not first: %v", todo["items"])
	}
	// A plan that loses to Nonno's GUARD, GUARD, RUSH loses, and pays nothing.
	status, body := c.do("POST", "/api/v1/tutorial/fight", `{"plan":["RUSH","RUSH","FEINT"]}`, cookie, "")
	if status != 200 || body["result"] != "LOSS" || body["done"] != false || body["rewardFish"].(float64) != 0 {
		t.Fatalf("bad plan: %d %v", status, body["result"])
	}
	// The counter plan wins and pays once.
	status, body = c.do("POST", "/api/v1/tutorial/fight", `{"plan":["FEINT","FEINT","GUARD"]}`, cookie, "")
	if status != 200 || body["result"] != "WIN" || body["done"] != true || body["rewardFish"].(float64) != 100 || len(body["events"].([]any)) == 0 {
		t.Fatalf("good plan: %d %v %v", status, body["result"], body["rewardFish"])
	}
	_, body = c.do("POST", "/api/v1/tutorial/fight", `{"plan":["FEINT","FEINT","GUARD"]}`, cookie, "")
	if body["rewardFish"].(float64) != 0 {
		t.Fatalf("paid twice")
	}
	if status, _ = c.do("POST", "/api/v1/tutorial/fight", `{"plan":["RUSH","NOPE","GUARD"]}`, cookie, ""); status != 400 {
		t.Fatalf("bad card: %d", status)
	}
	_, s := c.do("GET", "/api/v1/tutorial", "", cookie, "")
	if s["done"] != true || s["tries"].(float64) != 3 {
		t.Fatalf("state: %v", s)
	}
	var n int
	_ = st.Pool().QueryRow(context.Background(), `SELECT count(*) FROM funnel_steps WHERE step = 'tutorial_done'`).Scan(&n)
	if n != 1 {
		t.Fatalf("funnel tutorial_done: %d", n)
	}
}
