package httpapi_test

import (
	"context"
	"strconv"
	"testing"
	"time"
)

const passTxHash = "0x5eed0123456789abcdef0123456789abcdef0123456789abcdef0123456789ab"

func cashOf(t *testing.T, c *penguinClient, cookie string) float64 {
	t.Helper()
	_, me := c.do("GET", "/api/v1/wallet", "", cookie, "")
	if b, ok := me["balances"].(map[string]any); ok {
		return b["cashCoins"].(float64)
	}
	return me["cashCoins"].(float64)
}

func TestSeasonPassSpeedupAndVIP(t *testing.T) {
	ctx := context.Background()
	st := newTestStore(t)
	c := newPhase5Client(t, st)
	p := c.signup("pass-player")
	if status, body := c.do("POST", "/api/v1/activation", `{"depositTxHash":"`+passTxHash+`"}`, p, "pass-activate"); status != 200 {
		t.Fatalf("activate: %d %v", status, body)
	}
	cash := cashOf(t, c, p)
	if cash != 1000 {
		t.Fatalf("cash: %v", cash)
	}

	// --- Season pass ---
	c.do("GET", "/api/v1/hideout", "", p, "")
	status, pass := c.do("GET", "/api/v1/pass", "", p, "")
	if status != 200 || pass["tier"].(float64) != 0 || len(pass["tiers"].([]any)) != 30 {
		t.Fatalf("pass: %d %v", status, pass)
	}
	if status, _ := c.do("POST", "/api/v1/pass/claim", "", p, ""); status != 409 {
		t.Fatalf("claim nothing: %d", status)
	}
	// Building earns points; the daily cap holds.
	if status, body := c.do("POST", "/api/v1/hideout/buildings/1/upgrade", `{"building":"fish_market"}`, p, ""); status != 200 {
		t.Fatalf("build: %d %v", status, body)
	}
	_, pass = c.do("GET", "/api/v1/pass", "", p, "")
	if pass["points"].(float64) != 5 {
		t.Fatalf("points after build: %v", pass["points"])
	}
	season := int(pass["season"].(float64))
	_, _ = st.Pool().Exec(ctx, `UPDATE season_pass_points SET points = 299 WHERE season = $1`, season)
	_, _ = st.Pool().Exec(ctx, `INSERT INTO season_pass_points (user_id, season, day, points)
		SELECT id, $1, current_date - 1, 300 FROM users WHERE username = 'pass-player'`, season)
	c.do("POST", "/api/v1/share", `{"kind":"player"}`, p, "")
	_, pass = c.do("GET", "/api/v1/pass", "", p, "")
	if pass["points"].(float64) != 600 || pass["tier"].(float64) != 6 {
		t.Fatalf("capped points: %v tier %v", pass["points"], pass["tier"])
	}
	time.Sleep(600 * time.Millisecond)
	status, got := c.do("POST", "/api/v1/pass/claim", "", p, "")
	if status != 200 || len(got["cosmetics"].([]any)) != 0 {
		t.Fatalf("claim: %d %v", status, got)
	}
	// 50+60+70+80+90+100 fish
	if fish := got["goods"].(map[string]any)["fish"].(float64); fish != 450 {
		t.Fatalf("fish: %v", fish)
	}
	time.Sleep(600 * time.Millisecond)
	if status, _ := c.do("POST", "/api/v1/pass/claim", "", p, ""); status != 409 {
		t.Fatalf("claim twice: %d", status)
	}
	// Gold track: paid with coins once; it pays cosmetics only.
	if status, _ := c.do("POST", "/api/v1/pass/premium", `{"currency":"CASH_COINS"}`, p, ""); status != 400 {
		t.Fatalf("no key: %d", status)
	}
	if status, body := c.do("POST", "/api/v1/pass/premium", `{"currency":"CASH_COINS"}`, p, "gold-key-1"); status != 200 {
		t.Fatalf("premium: %d %v", status, body)
	}
	if status, _ := c.do("POST", "/api/v1/pass/premium", `{"currency":"CASH_COINS"}`, p, "gold-key-2"); status != 409 {
		t.Fatalf("premium twice: %d", status)
	}
	if got := cashOf(t, c, p); got != cash-300 {
		t.Fatalf("cash after gold: %v", got)
	}
	cash -= 300
	time.Sleep(600 * time.Millisecond)
	status, got = c.do("POST", "/api/v1/pass/claim", "", p, "")
	if status != 200 || len(got["goods"].(map[string]any)) != 0 || len(got["cosmetics"].([]any)) != 1 || got["cosmetics"].([]any)[0] != "color_pass" {
		t.Fatalf("gold claim: %d %v", status, got)
	}

	// --- Speed-up ---
	status, q := c.do("GET", "/api/v1/hideout/speedup", "", p, "")
	if status != 200 || q["build"] == nil {
		t.Fatalf("quote: %d %v", status, q)
	}
	price := q["price"].(float64)
	if price < 1 {
		t.Fatalf("price: %v", price)
	}
	if status, body := c.do("POST", "/api/v1/hideout/speedup", `{"currency":"CASH_COINS","maxPrice":0}`, p, "speed-key-low"); status != 409 || body["code"] != "PRICE_CHANGED" {
		t.Fatalf("low max: %d %v", status, body)
	}
	maxPrice := strconv.Itoa(int(price) + 1)
	if status, body := c.do("POST", "/api/v1/hideout/speedup", `{"currency":"CASH_COINS","maxPrice":`+maxPrice+`}`, p, "speed-key-1"); status != 200 {
		t.Fatalf("speedup: %d %v", status, body)
	}
	_, hide := c.do("GET", "/api/v1/hideout", "", p, "")
	if hide["queue"] != nil {
		t.Fatalf("build still running: %v", hide["queue"])
	}
	if got := cashOf(t, c, p); got > cash-price+1 || got < cash-price-1 {
		t.Fatalf("cash after speedup: %v (was %v, price %v)", got, cash, price)
	}
	cash = cashOf(t, c, p)
	if status, _ := c.do("POST", "/api/v1/hideout/speedup", `{"currency":"CASH_COINS","maxPrice":100}`, p, "speed-key-2"); status != 409 {
		t.Fatalf("nothing to speed up: %d", status)
	}

	// --- VIP ---
	time.Sleep(600 * time.Millisecond)
	if status, _ := c.do("PUT", "/api/v1/cosmetics/style", `{"frame":"frame_vip","nameColor":""}`, p, ""); status != 409 {
		t.Fatalf("vip frame without vip: %d", status)
	}
	if status, body := c.do("POST", "/api/v1/vip", `{"currency":"CASH_COINS"}`, p, "vip-key-1"); status != 200 || body["active"] != true {
		t.Fatalf("vip: %d %v", status, body)
	}
	// A replay charges nothing more.
	c.do("POST", "/api/v1/vip", `{"currency":"CASH_COINS"}`, p, "vip-key-1")
	if got := cashOf(t, c, p); got != cash-500 {
		t.Fatalf("cash after vip: %v", got)
	}
	time.Sleep(600 * time.Millisecond)
	if status, body := c.do("PUT", "/api/v1/cosmetics/style", `{"frame":"frame_vip","nameColor":"color_vip"}`, p, ""); status != 200 || body["frame"] != "frame_vip" {
		t.Fatalf("wear vip: %d %v", status, body)
	}
	// When VIP ends, the looks come off.
	_, _ = st.Pool().Exec(ctx, `UPDATE player_vip SET until = now() - interval '1 minute'`)
	_, cos := c.do("GET", "/api/v1/cosmetics", "", p, "")
	if style := cos["style"].(map[string]any); style["frame"] != nil || style["nameColor"] != nil {
		t.Fatalf("vip style after expiry: %v", style)
	}
	if status, _ := c.do("POST", "/api/v1/vip", `{"currency":"CASH_COINS"}`, p, "vip-key-2"); status != 402 {
		t.Fatalf("vip without enough coins: %d", status)
	}
}
