package httpapi_test

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"pengu/internal/config"
	"pengu/internal/httpapi"
	"pengu/internal/store"
)

const fakeTxHash = "0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
const fakeTxHash2 = "0xabcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789"

func newPhase5Client(t *testing.T, st *store.Store) *penguinClient {
	t.Helper()
	cfg := config.Config{
		AppEnv:                 "development",
		SessionTTL:             168 * time.Hour,
		MaxActivePlayers:       1000,
		GameTimezone:           "UTC",
		LoadoutLockTime:        "23:55",
		FightTime:              "00:00",
		FakeMoneyMode:          true,
		ActivationDepositUSDT:  10,
		ActivationCashCoins:    1000,
		ActivationVoucherCoins: 500,
		CoinsPerUSDT:           100,
		WithdrawalFeeUSDT:      1,
	}
	srv := httptest.NewServer(httpapi.NewServer(cfg, st).Router())
	t.Cleanup(srv.Close)
	return &penguinClient{t: t, server: srv, http: &http.Client{}}
}

// referralCodeOf fetches the user's own referral code via GET /auth/me.
func referralCodeOf(t *testing.T, c *penguinClient, cookie string) string {
	t.Helper()
	status, body := c.do("GET", "/api/v1/auth/me", "", cookie, "")
	if status != 200 {
		t.Fatalf("me: %d %v", status, body)
	}
	ref := body["referral"].(map[string]any)
	code, _ := ref["code"].(string)
	if len(code) != 8 {
		t.Fatalf("referral code: %q", code)
	}
	return code
}

func walletBalances(t *testing.T, c *penguinClient, cookie string) (cash, voucher int64) {
	t.Helper()
	status, body := c.do("GET", "/api/v1/wallet", "", cookie, "")
	if status != 200 {
		t.Fatalf("wallet: %d %v", status, body)
	}
	bal := body["balances"].(map[string]any)
	return int64(bal["cashCoins"].(float64)), int64(bal["voucherCoins"].(float64))
}

func TestReferralAndActivationFlow(t *testing.T) {
	st := newTestStore(t)
	c := newPhase5Client(t, st)

	cookieA := c.signup("referrer-a")
	codeA := referralCodeOf(t, c, cookieA)

	// --- signup with a valid referral code ---
	cookieB := c.signupWithReferral("referred-b", codeA)

	// --- signup with an unknown referral code -> 400 INVALID_REFERRAL ---
	status, body := c.do("POST", "/api/v1/auth/signup",
		`{"username":"nobody-c","password":"integration-secret","referralCode":"ZZZZZZZZ"}`, "", "")
	if status != 400 || body["code"] != "INVALID_REFERRAL" {
		t.Fatalf("unknown referral code: %d %v", status, body)
	}

	// referrer sees the signup (referredCount=1, not yet activated)
	_, body = c.do("GET", "/api/v1/auth/me", "", cookieA, "")
	ref := body["referral"].(map[string]any)
	if ref["referredCount"].(float64) != 1 || ref["activatedCount"].(float64) != 0 || ref["voucherEarned"].(float64) != 0 {
		t.Fatalf("referral before activation: %v", ref)
	}

	// --- activation guards ---
	status, body = c.do("POST", "/api/v1/activation", `{"depositTxHash":"`+fakeTxHash+`"}`, cookieB, "")
	if status != 400 { // missing Idempotency-Key
		t.Fatalf("activation without key: %d %v", status, body)
	}
	status, body = c.do("POST", "/api/v1/activation", `{"depositTxHash":"0xdeadbeef"}`, cookieB, "idem-bad-hash")
	if status != 422 || body["code"] != "INVALID_DEPOSIT" {
		t.Fatalf("activation bad hash: %d %v", status, body)
	}

	// --- fake activation succeeds ---
	status, body = c.do("POST", "/api/v1/activation", `{"depositTxHash":"`+fakeTxHash+`"}`, cookieB, "idem-activate-b")
	if status != 200 {
		t.Fatalf("activation: %d %v", status, body)
	}
	if body["status"] != "ACTIVE" {
		t.Fatalf("activation status: %v", body)
	}
	credited := body["credited"].(map[string]any)
	if credited["cashCoins"].(float64) != 1000 || credited["voucherCoins"].(float64) != 500 {
		t.Fatalf("credited: %v", credited)
	}

	// wallet reflects the mint
	cash, voucher := walletBalances(t, c, cookieB)
	if cash != 1000 || voucher != 500 {
		t.Fatalf("balances after activation: cash=%d voucher=%d", cash, voucher)
	}
	// deposit recorded as CREDITED
	_, body = c.do("GET", "/api/v1/wallet", "", cookieB, "")
	deposits := body["deposits"].([]any)
	if len(deposits) != 1 || deposits[0].(map[string]any)["status"] != "CREDITED" {
		t.Fatalf("deposits: %v", deposits)
	}
	if body["withdrawals"] == nil || len(body["withdrawals"].([]any)) != 0 {
		t.Fatalf("withdrawals should be empty: %v", body["withdrawals"])
	}
	if body["linkedWallet"] != nil {
		t.Fatalf("linkedWallet should be null: %v", body["linkedWallet"])
	}
	if body["coinsPerUsdt"].(float64) != 100 || body["withdrawalFeeUsdt"].(float64) != 1 {
		t.Fatalf("wallet config fields: %v", body)
	}

	// --- referrer got exactly 50 voucher ---
	cash, voucher = walletBalances(t, c, cookieA)
	if cash != 0 || voucher != 50 {
		t.Fatalf("referrer balances: cash=%d voucher=%d, want 0/50", cash, voucher)
	}
	_, body = c.do("GET", "/api/v1/auth/me", "", cookieA, "")
	ref = body["referral"].(map[string]any)
	if ref["activatedCount"].(float64) != 1 || ref["voucherEarned"].(float64) != 50 {
		t.Fatalf("referral after activation: %v", ref)
	}

	// --- double activation -> 409, reward not paid twice ---
	status, body = c.do("POST", "/api/v1/activation", `{"depositTxHash":"`+fakeTxHash+`"}`, cookieB, "idem-activate-b-2")
	if status != 409 || body["code"] != "ALREADY_ACTIVE" {
		t.Fatalf("double activation: %d %v", status, body)
	}
	_, voucher = walletBalances(t, c, cookieA)
	if voucher != 50 {
		t.Fatalf("referral reward paid twice: voucher=%d", voucher)
	}

	// --- cross-user hash replay -> 409 DEPOSIT_ALREADY_CREDITED ---
	cookieC := c.signup("referred-c")
	status, body = c.do("POST", "/api/v1/activation", `{"depositTxHash":"`+fakeTxHash+`"}`, cookieC, "idem-activate-c")
	if status != 409 || body["code"] != "DEPOSIT_ALREADY_CREDITED" {
		t.Fatalf("cross-user hash replay: %d %v", status, body)
	}
}

func TestMarketAndTasksFlow(t *testing.T) {
	st := newTestStore(t)
	c := newPhase5Client(t, st)

	cookie := c.signup("shopper")
	status, body := c.do("POST", "/api/v1/activation", `{"depositTxHash":"`+fakeTxHash2+`"}`, cookie, "idem-activate-shopper")
	if status != 200 {
		t.Fatalf("activation: %d %v", status, body)
	}

	// --- catalog: deterministic, 6 items, refreshesAt present ---
	status, cat1 := c.do("GET", "/api/v1/market/catalog", "", cookie, "")
	if status != 200 {
		t.Fatalf("catalog: %d %v", status, cat1)
	}
	items1 := cat1["items"].([]any)
	if len(items1) != 6 {
		t.Fatalf("catalog size: %d, want 6", len(items1))
	}
	if cat1["refreshesAt"] == nil {
		t.Fatal("catalog missing refreshesAt")
	}
	_, cat2 := c.do("GET", "/api/v1/market/catalog", "", cookie, "")
	items2 := cat2["items"].([]any)
	for i := range items1 {
		if items1[i].(map[string]any)["itemId"] != items2[i].(map[string]any)["itemId"] {
			t.Fatal("catalog not deterministic within a day")
		}
	}

	// Pick a cash-purchasable catalog item the user does NOT already own
	// (starter grants are the COMMON ones) and cheap enough that the
	// balance guard passes even for the re-purchase attempt below.
	var buy map[string]any
	for _, raw := range items1 {
		it := raw.(map[string]any)
		if it["currency"] == "CASH_COINS" && it["rarity"] != "COMMON" && int64(it["price"].(float64)) <= 500 {
			buy = it
			break
		}
	}
	if buy == nil {
		t.Fatal("no suitable cash item in catalog")
	}
	itemID := buy["itemId"].(string)
	price := int64(buy["price"].(float64))

	// --- purchase guards ---
	status, resp := c.do("POST", "/api/v1/market/purchase", `{"itemId":"`+itemID+`","currency":"CASH_COINS"}`, cookie, "")
	if status != 400 { // missing Idempotency-Key
		t.Fatalf("purchase without key: %d %v", status, resp)
	}
	status, resp = c.do("POST", "/api/v1/market/purchase", `{"itemId":"00000000-0000-0000-0000-0000000000ff","currency":"CASH_COINS"}`, cookie, "idem-not-in-catalog")
	if status != 409 || resp["code"] != "ITEM_NOT_IN_CATALOG" {
		t.Fatalf("not in catalog: %d %v", status, resp)
	}

	// --- successful purchase debits once and grants the item ---
	status, resp = c.do("POST", "/api/v1/market/purchase", `{"itemId":"`+itemID+`","currency":"CASH_COINS"}`, cookie, "idem-buy-1")
	if status != 200 {
		t.Fatalf("purchase: %d %v", status, resp)
	}
	bal := resp["balances"].(map[string]any)
	if int64(bal["cashCoins"].(float64)) != 1000-price {
		t.Fatalf("cash after purchase: %v, want %d", bal["cashCoins"], 1000-price)
	}
	boughtItem := resp["item"].(map[string]any)
	if boughtItem["itemId"] != itemID {
		t.Fatalf("purchased item: %v", boughtItem)
	}

	// replay with the same key -> 200, no second debit
	status, resp = c.do("POST", "/api/v1/market/purchase", `{"itemId":"`+itemID+`","currency":"CASH_COINS"}`, cookie, "idem-buy-1")
	if status != 200 {
		t.Fatalf("purchase replay: %d %v", status, resp)
	}
	bal = resp["balances"].(map[string]any)
	if int64(bal["cashCoins"].(float64)) != 1000-price {
		t.Fatalf("replay double-debited: %v", bal["cashCoins"])
	}

	// buying it again with a NEW key -> 409 ALREADY_OWNED
	status, resp = c.do("POST", "/api/v1/market/purchase", `{"itemId":"`+itemID+`","currency":"CASH_COINS"}`, cookie, "idem-buy-again")
	if status != 409 || resp["code"] != "ALREADY_OWNED" {
		t.Fatalf("re-purchase owned item: %d %v", status, resp)
	}

	// voucher-only check: COMMON items have price_voucher=0 -> 400
	var common map[string]any
	for _, raw := range items1 {
		it := raw.(map[string]any)
		if it["rarity"] == "COMMON" {
			common = it
			break
		}
	}
	if common != nil {
		status, resp = c.do("POST", "/api/v1/market/purchase",
			`{"itemId":"`+common["itemId"].(string)+`","currency":"VOUCHER_COINS"}`, cookie, "idem-wrong-currency")
		if status != 400 {
			t.Fatalf("voucher-ineligible item: %d %v", status, resp)
		}
	}

	// insufficient funds: a fresh unactivated user has 0 everywhere
	broke := c.signup("broke-user")
	status, resp = c.do("POST", "/api/v1/market/purchase", `{"itemId":"`+itemID+`","currency":"CASH_COINS"}`, broke, "idem-broke-buy")
	if status != 402 || resp["code"] != "INSUFFICIENT_FUNDS" {
		t.Fatalf("insufficient funds: %d %v", status, resp)
	}

	// --- tasks ---
	status, body = c.do("GET", "/api/v1/tasks", "", cookie, "")
	if status != 200 {
		t.Fatalf("tasks: %d %v", status, body)
	}
	tasks := body["tasks"].([]any)
	if len(tasks) != 5 {
		t.Fatalf("task count: %d, want 5", len(tasks))
	}
	if body["prepPoints"].(float64) != 0 || body["prepPointsCap"].(float64) != 10 {
		t.Fatalf("prep points: %v", body)
	}

	// missing key -> 400
	status, resp = c.do("POST", "/api/v1/tasks/visit_market/complete", "", cookie, "")
	if status != 400 {
		t.Fatalf("task complete without key: %d %v", status, resp)
	}
	// unknown task -> 404
	status, resp = c.do("POST", "/api/v1/tasks/nope/complete", "", cookie, "idem-task-nope")
	if status != 404 {
		t.Fatalf("unknown task: %d %v", status, resp)
	}

	// visit_market (target 1, reward 5 voucher + 10 xp + 1 prep)
	status, resp = c.do("POST", "/api/v1/tasks/visit_market/complete", "", cookie, "idem-task-visit")
	if status != 200 || resp["completed"] != true || resp["progress"].(float64) != 1 {
		t.Fatalf("complete visit_market: %d %v", status, resp)
	}
	// repeat -> 409
	status, resp = c.do("POST", "/api/v1/tasks/visit_market/complete", "", cookie, "idem-task-visit-2")
	if status != 409 || resp["code"] != "TASK_ALREADY_COMPLETED" {
		t.Fatalf("repeat completion: %d %v", status, resp)
	}

	// training (target 3): two partials, then completion
	for i, want := range []bool{false, false, true} {
		status, resp = c.do("POST", "/api/v1/tasks/training/complete", "", cookie, "idem-task-training-"+string(rune('1'+i)))
		if status != 200 || resp["completed"] != want || resp["progress"].(float64) != float64(i+1) {
			t.Fatalf("training step %d: %d %v", i+1, status, resp)
		}
	}

	// rewards landed: xp 10+30=40, voucher 500 (activation) + 5 (visit_market) = 505
	_, body = c.do("GET", "/api/v1/penguin", "", cookie, "")
	stats := body["stats"].(map[string]any)
	if stats["xp"].(float64) != 40 {
		t.Fatalf("xp after tasks: %v", stats["xp"])
	}
	_, voucher := walletBalances(t, c, cookie)
	if voucher != 505 {
		t.Fatalf("voucher after tasks: %d, want 505", voucher)
	}

	// prep points accumulated (visit_market 1 + training 2 = 3)
	_, body = c.do("GET", "/api/v1/tasks", "", cookie, "")
	if body["prepPoints"].(float64) != 3 {
		t.Fatalf("prepPoints after completions: %v", body["prepPoints"])
	}
}
