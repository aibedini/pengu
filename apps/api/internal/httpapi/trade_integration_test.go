package httpapi_test

import (
	"context"
	"fmt"
	"sync"
	"testing"
	"time"
)

func TestTradeMarket(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	seller := c.signup("trader-s")
	buyer := c.signup("trader-b")
	rival := c.signup("trader-r")
	for _, ck := range []string{seller, buyer, rival} {
		c.do("GET", "/api/v1/hideout", "", ck, "")
	}
	ctx := context.Background()
	if _, err := st.ExecForTest(ctx, `UPDATE hideouts SET fish_milli = 1000000, ice_milli = 500000`); err != nil {
		t.Fatal(err)
	}

	if status, body := c.do("POST", "/api/v1/trade/offers", `{"good":"fish","quantity":10,"priceFish":1}`, seller, ""); status != 400 {
		t.Fatalf("fish offer: %d %v", status, body)
	}
	status, body := c.do("POST", "/api/v1/trade/offers", `{"good":"ice","quantity":100,"priceFish":3}`, seller, "")
	if status != 201 {
		t.Fatalf("create offer: %d %v", status, body)
	}
	offer := body["id"].(string)
	_, h := c.do("GET", "/api/v1/hideout", "", seller, "")
	if ice := goodAmount(t, h, "ice"); ice > 400+1 {
		t.Fatalf("ice not escrowed: %d", ice)
	}

	if status, _ := c.do("POST", "/api/v1/trade/offers/"+offer+"/buy", `{"quantity":10}`, seller, ""); status != 403 {
		t.Fatalf("self buy: %d", status)
	}
	status, body = c.do("POST", "/api/v1/trade/offers/"+offer+"/buy", `{"quantity":40}`, buyer, "")
	if status != 200 || body["quantityLeft"].(float64) != 60 {
		t.Fatalf("buy 40: %d %v", status, body)
	}
	var fills, fee int64
	if err := st.Pool().QueryRow(ctx, `SELECT count(*), sum(fee_fish) FROM trade_fills`).Scan(&fills, &fee); err != nil || fills != 1 || fee != 2 {
		t.Fatalf("fills=%d fee=%d err=%v", fills, fee, err)
	}
	var sellerFish, buyerFish, buyerIce int64
	if err := st.Pool().QueryRow(ctx, `SELECT h.fish_milli FROM hideouts h JOIN users u ON u.id = h.user_id WHERE u.username = 'trader-s'`).Scan(&sellerFish); err != nil {
		t.Fatal(err)
	}
	if err := st.Pool().QueryRow(ctx, `SELECT h.fish_milli, h.ice_milli FROM hideouts h JOIN users u ON u.id = h.user_id WHERE u.username = 'trader-b'`).Scan(&buyerFish, &buyerIce); err != nil {
		t.Fatal(err)
	}
	// Seller: +120 - 2 fee (plus a few milli of accrual); buyer: -120 fish (+100 First Deal reward), +40 ice.
	if sellerFish < 1118000 || sellerFish > 1119000 || buyerFish > 980000+1000 || buyerIce < 540000 {
		t.Fatalf("seller fish %d buyer fish %d ice %d", sellerFish, buyerFish, buyerIce)
	}

	// Two buyers race for the rest: the offer never oversells.
	time.Sleep(time.Second)
	var wg sync.WaitGroup
	codes := make([]int, 2)
	for i, ck := range []string{buyer, rival} {
		wg.Add(1)
		go func(i int, ck string) {
			defer wg.Done()
			codes[i], _ = c.do("POST", "/api/v1/trade/offers/"+offer+"/buy", `{"quantity":60}`, ck, "")
		}(i, ck)
	}
	wg.Wait()
	var sold int64
	if err := st.Pool().QueryRow(ctx, `SELECT sum(qty) FROM trade_fills WHERE offer_id = $1`, offer).Scan(&sold); err != nil || sold != 100 {
		t.Fatalf("sold %d (codes %v, err %v)", sold, codes, err)
	}
	if fmt.Sprint(codes) != "[200 409]" && fmt.Sprint(codes) != "[409 200]" {
		t.Fatalf("race codes %v, want one 200 and one 409", codes)
	}

	// Cancel returns unsold goods; a filled offer cannot be cancelled.
	if status, _ := c.do("POST", "/api/v1/trade/offers/"+offer+"/cancel", "", seller, ""); status != 409 {
		t.Fatalf("cancel filled: %d", status)
	}
	_, body = c.do("POST", "/api/v1/trade/offers", `{"good":"ice","quantity":50,"priceFish":5}`, seller, "")
	second := body["id"].(string)
	if status, _ := c.do("POST", "/api/v1/trade/offers/"+second+"/cancel", "", buyer, ""); status != 403 {
		t.Fatalf("cancel someone else's: %d", status)
	}
	time.Sleep(time.Second)
	status, body = c.do("POST", "/api/v1/trade/offers/"+second+"/cancel", "", seller, "")
	if status != 200 || body["status"] != "CANCELLED" {
		t.Fatalf("cancel: %d %v", status, body)
	}
	status, body = c.do("GET", "/api/v1/trade?good=ice", "", buyer, "")
	if status != 200 || len(body["offers"].([]any)) != 0 {
		t.Fatalf("book after: %d %v", status, body)
	}
}
