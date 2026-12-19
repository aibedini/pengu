package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"pengu/internal/config"
	"pengu/internal/notify"
)

// A fake Telegram API that records sendMessage calls.
type fakeBot struct {
	mu   sync.Mutex
	sent []map[string]any
}

func (f *fakeBot) handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/sendMessage") {
			var m map[string]any
			_ = json.NewDecoder(r.Body).Decode(&m)
			f.mu.Lock()
			f.sent = append(f.sent, m)
			f.mu.Unlock()
		}
		_, _ = w.Write([]byte(`{"ok":true,"result":[]}`))
	})
}

func (f *fakeBot) texts() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	var out []string
	for _, m := range f.sent {
		out = append(out, m["text"].(string))
	}
	return out
}

func TestNotifyTelegramLinkAndDispatch(t *testing.T) {
	ctx := context.Background()
	st := newTestStore(t)
	fb := &fakeBot{}
	api := httptest.NewServer(fb.handler())
	defer api.Close()
	tweak := func(c *config.Config) {
		c.TelegramBotToken, c.TelegramBotName, c.TelegramAPIBase = "TOKEN", "pengu_bot", api.URL
		c.PublicAppURL = "https://pengu.test"
	}
	c := newPenguinClientWith(t, st, tweak)
	tok := c.signup("ntf-a")

	status, s := c.do("GET", "/api/v1/notify", "", tok, "")
	if status != 200 {
		t.Fatalf("settings: %d %v", status, s)
	}
	ch := s["channels"].(map[string]any)
	if !ch["telegram"].(map[string]any)["available"].(bool) || ch["bale"].(map[string]any)["available"].(bool) {
		t.Fatalf("channels: %v", ch)
	}
	if status, _ := c.do("POST", "/api/v1/notify/link/bale", "", tok, ""); status != 404 {
		t.Fatalf("bale link: %d", status)
	}
	status, l := c.do("POST", "/api/v1/notify/link/telegram", "", tok, "")
	if status != 200 || !strings.HasPrefix(l["url"].(string), "https://t.me/pengu_bot?start=") {
		t.Fatalf("link: %d %v", status, l)
	}

	cfg := config.Config{GameTimezone: "UTC", PublicAppURL: "https://pengu.test"}
	tweak(&cfg)
	ns := notify.New(st.Pool(), cfg)
	ns.HandleChat(ctx, notify.Telegram, 777, "/start wrongcode")
	ns.HandleChat(ctx, notify.Telegram, 777, "/start "+l["code"].(string))
	_, s = c.do("GET", "/api/v1/notify", "", tok, "")
	if !s["channels"].(map[string]any)["telegram"].(map[string]any)["linked"].(bool) {
		t.Fatalf("not linked: %v", s)
	}
	// The code is single use.
	ns.HandleChat(ctx, notify.Telegram, 888, "/start "+l["code"].(string))
	var n int
	_ = st.Pool().QueryRow(ctx, `SELECT count(*) FROM notify_links`).Scan(&n)
	if n != 1 {
		t.Fatalf("links: %d", n)
	}

	// Turn quiet hours off so the test passes at any time of day.
	if status, _ := c.do("PUT", "/api/v1/notify", `{"muted":false,"quiet":false}`, tok, ""); status != 200 {
		t.Fatalf("prefs: %d", status)
	}
	_, _ = st.Pool().Exec(ctx, `INSERT INTO notifications (user_id, kind, payload)
		SELECT id, 'raided', '{"from":"bad-guy","lost":true}' FROM users WHERE username = 'ntf-a'`)
	_, _ = st.Pool().Exec(ctx, `INSERT INTO notifications (user_id, kind, payload)
		SELECT id, 'achievement', '{}' FROM users WHERE username = 'ntf-a'`)
	before := len(fb.texts())
	if _, err := ns.Dispatch(ctx, 100); err != nil {
		t.Fatal(err)
	}
	texts := fb.texts()[before:]
	if len(texts) != 1 || !strings.Contains(texts[0], "bad-guy") || !strings.Contains(texts[0], "https://pengu.test/play/raids") {
		t.Fatalf("sent: %q", texts)
	}
	// Already stamped: nothing goes out twice.
	if k, _ := ns.Dispatch(ctx, 100); k != 0 {
		t.Fatalf("second dispatch handled %d", k)
	}

	// Muted players get nothing.
	c.do("PUT", "/api/v1/notify", `{"muted":true,"quiet":false}`, tok, "")
	_, _ = st.Pool().Exec(ctx, `INSERT INTO notifications (user_id, kind, payload)
		SELECT id, 'raided', '{"from":"x","lost":true}' FROM users WHERE username = 'ntf-a'`)
	before = len(fb.texts())
	_, _ = ns.Dispatch(ctx, 100)
	if len(fb.texts()) != before {
		t.Fatalf("muted player was messaged")
	}

	// Energy-full reminder goes once a day to linked players.
	c.do("PUT", "/api/v1/notify", `{"muted":false,"quiet":false}`, tok, "")
	_, _ = st.Pool().Exec(ctx, `INSERT INTO player_crime (user_id, energy, energy_at) SELECT id, 10, now() - interval '2 hours' FROM users WHERE username = 'ntf-a'`)
	noon := time.Date(2026, 1, 1, 11, 0, 0, 0, time.UTC) // before the noon chest nudge
	if got := ns.Remind(ctx, noon, noon.Add(12*time.Hour), nil); got != 1 {
		t.Fatalf("reminders: %d", got)
	}
	if got := ns.Remind(ctx, noon, noon.Add(12*time.Hour), nil); got != 0 {
		t.Fatalf("second reminders: %d", got)
	}

	// Push needs keys; without them subscribe is refused.
	if status, _ := c.do("POST", "/api/v1/notify/push", `{"endpoint":"https://push.example/x","keys":{"p256dh":"a","auth":"b"}}`, tok, ""); status != 404 {
		t.Fatalf("push without keys: %d", status)
	}
	if status, _ := c.do("DELETE", "/api/v1/notify/link/telegram", "", tok, ""); status != 204 {
		t.Fatalf("unlink: %d", status)
	}
}
