package httpapi_test

import "testing"

func TestTodoList(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookie := c.signup("todo-player")
	c.do("GET", "/api/v1/home", "", cookie, "") // creates the hideout
	status, body := c.do("GET", "/api/v1/todo", "", cookie, "")
	if status != 200 {
		t.Fatalf("todo: %d %v", status, body)
	}
	keys := map[string]map[string]any{}
	for _, it := range body["items"].([]any) {
		m := it.(map[string]any)
		keys[m["key"].(string)] = m
	}
	for _, k := range []string{"streak", "build", "street"} {
		if keys[k] == nil {
			t.Fatalf("missing %s in %v", k, body["items"])
		}
	}
	if keys["street"]["count"].(float64) != 5 {
		t.Fatalf("street count: %v", keys["street"])
	}
	c.do("POST", "/api/v1/streak/claim", "", cookie, "")
	_, body = c.do("GET", "/api/v1/todo", "", cookie, "")
	for _, it := range body["items"].([]any) {
		if it.(map[string]any)["key"] == "streak" {
			t.Fatalf("streak still listed after claim")
		}
	}
}
