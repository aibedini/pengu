package httpapi_test

import "testing"

func TestFriends(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	a := c.signup("pal-a")
	b := c.signup("pal-b")
	c.do("GET", "/api/v1/home", "", a, "")
	c.do("GET", "/api/v1/home", "", b, "")
	if status, _ := c.do("PUT", "/api/v1/friends/pal-b", "", a, ""); status != 204 {
		t.Fatalf("follow: %d", status)
	}
	if status, _ := c.do("PUT", "/api/v1/friends/pal-a", "", a, ""); status != 400 {
		t.Fatalf("self follow: %d", status)
	}
	if status, _ := c.do("PUT", "/api/v1/friends/nobody-here", "", a, ""); status != 404 {
		t.Fatalf("unknown: %d", status)
	}
	_, body := c.do("GET", "/api/v1/friends", "", a, "")
	fr := body["friends"].([]any)
	if len(fr) != 1 || fr[0].(map[string]any)["username"] != "pal-b" || fr[0].(map[string]any)["mutual"] != false {
		t.Fatalf("friends: %v", body)
	}
	c.do("PUT", "/api/v1/friends/pal-a", "", b, "")
	_, body = c.do("GET", "/api/v1/friends", "", a, "")
	if body["friends"].([]any)[0].(map[string]any)["mutual"] != true || body["followers"].(float64) != 1 {
		t.Fatalf("mutual: %v", body)
	}
	_, p := c.do("GET", "/api/v1/players/pal-b", "", a, "")
	if p["following"] != true || p["followsMe"] != true || p["player"].(map[string]any)["league"] == "" {
		t.Fatalf("player: %v", p)
	}
	_, n := c.do("GET", "/api/v1/notifications", "", b, "")
	found := false
	for _, x := range n["notifications"].([]any) {
		if x.(map[string]any)["kind"] == "friend_followed" {
			found = true
		}
	}
	if !found {
		t.Fatalf("no friend_followed notification: %v", n)
	}
	if status, _ := c.do("DELETE", "/api/v1/friends/pal-b", "", a, ""); status != 204 {
		t.Fatalf("unfollow: %d", status)
	}
	_, body = c.do("GET", "/api/v1/friends", "", a, "")
	if len(body["friends"].([]any)) != 0 {
		t.Fatalf("after unfollow: %v", body)
	}
}
