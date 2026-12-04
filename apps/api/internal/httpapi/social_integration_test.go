package httpapi_test

import (
	"strings"
	"testing"
)

func TestMessagingNotificationsAndProgress(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	a := c.signup("don-a")
	b := c.signup("don-b")
	for _, ck := range []string{a, b} {
		if status, body := c.do("GET", "/api/v1/hideout", "", ck, ""); status != 200 {
			t.Fatalf("hideout: %d %v", status, body)
		}
	}

	// DM a -> b.
	status, body := c.do("POST", "/api/v1/messages/don-b", `{"body":"  meet me at the docks  "}`, a, "")
	if status != 201 || body["body"] != "meet me at the docks" {
		t.Fatalf("send: %d %v", status, body)
	}
	c.do("POST", "/api/v1/messages/don-b", `{"body":"bring fish"}`, a, "")
	status, body = c.do("GET", "/api/v1/unread", "", b, "")
	if status != 200 || body["messages"].(float64) != 2 || body["notifications"].(float64) != 1 {
		t.Fatalf("unread b: %d %v (one coalesced DM notification expected)", status, body)
	}
	status, body = c.do("GET", "/api/v1/messages/", "", b, "")
	convs := body["conversations"].([]any)
	if status != 200 || len(convs) != 1 || convs[0].(map[string]any)["peer"] != "don-a" ||
		convs[0].(map[string]any)["unreadCount"].(float64) != 2 {
		t.Fatalf("conversations: %d %v", status, body)
	}
	status, body = c.do("GET", "/api/v1/messages/don-a", "", b, "")
	msgs := body["messages"].([]any)
	if status != 200 || len(msgs) != 2 || msgs[1].(map[string]any)["body"] != "bring fish" {
		t.Fatalf("thread: %d %v", status, body)
	}
	if _, body = c.do("GET", "/api/v1/unread", "", b, ""); body["messages"].(float64) != 0 || body["notifications"].(float64) != 0 {
		t.Fatalf("thread did not mark read: %v", body)
	}

	// Validation.
	for _, tc := range []struct {
		path, body string
		want       int
	}{
		{"/api/v1/messages/don-b", `{"body":"   "}`, 400},
		{"/api/v1/messages/don-b", `{"body":"` + strings.Repeat("x", 501) + `"}`, 400},
		{"/api/v1/messages/don-a", `{"body":"hi me"}`, 400},
		{"/api/v1/messages/nobody", `{"body":"hi"}`, 404},
	} {
		if status, body = c.do("POST", tc.path, tc.body, a, ""); status != tc.want && status != 429 {
			t.Fatalf("%s %s: %d %v", tc.path, tc.body, status, body)
		}
	}

	// Block: b blocks a, a can no longer DM b.
	if status, _ = c.do("PUT", "/api/v1/blocks/don-a", "", b, ""); status != 204 {
		t.Fatalf("block: %d", status)
	}
	if status, body = c.do("POST", "/api/v1/messages/don-b", `{"body":"hello?"}`, a, ""); status != 403 && status != 429 {
		t.Fatalf("blocked send: %d %v", status, body)
	}

	// District room.
	if status, body = c.do("POST", "/api/v1/district-chat/", `{"body":"family meeting tonight"}`, b, ""); status != 201 {
		t.Fatalf("room post: %d %v", status, body)
	}
	status, body = c.do("GET", "/api/v1/district-chat/", "", b, "")
	if status != 200 || len(body["messages"].([]any)) != 1 || body["districtId"].(float64) == 0 {
		t.Fatalf("room: %d %v", status, body)
	}

	// Progress: first message unlocked an achievement; streak claims once a day.
	status, body = c.do("GET", "/api/v1/progress", "", a, "")
	if status != 200 || body["rank"].(map[string]any)["key"] != "associate" {
		t.Fatalf("progress: %d %v", status, body)
	}
	unlocked := map[string]bool{}
	for _, raw := range body["achievements"].([]any) {
		ach := raw.(map[string]any)
		if ach["unlockedAt"] != nil {
			unlocked[ach["key"].(string)] = true
		}
	}
	if !unlocked["first_words"] {
		t.Fatalf("first_words not unlocked: %v", body["achievements"])
	}
	status, body = c.do("POST", "/api/v1/streak/claim", "", a, "")
	if status != 200 || body["rewardFish"].(float64) != 100 {
		t.Fatalf("claim: %d %v", status, body)
	}
	if status, body = c.do("POST", "/api/v1/streak/claim", "", a, ""); status != 409 {
		t.Fatalf("second claim: %d %v", status, body)
	}
	status, body = c.do("GET", "/api/v1/notifications/", "", a, "")
	kinds := map[string]bool{}
	for _, raw := range body["notifications"].([]any) {
		kinds[raw.(map[string]any)["kind"].(string)] = true
	}
	if status != 200 || !kinds["achievement"] || !kinds["streak"] {
		t.Fatalf("notifications: %d %v", status, body)
	}
	if status, _ = c.do("POST", "/api/v1/notifications/read", "", a, ""); status != 204 {
		t.Fatalf("mark read: %d", status)
	}
}
