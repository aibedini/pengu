package httpapi_test

import (
	"context"
	"testing"
	"time"
)

func TestStreakFreezeAndVacation(t *testing.T) {
	ctx := context.Background()
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	a := c.signup("vac-a")
	c.do("GET", "/api/v1/hideout", "", a, "")
	var id string
	_ = st.Pool().QueryRow(ctx, `SELECT id FROM users WHERE username = 'vac-a'`).Scan(&id)

	// One missed day eats the freeze instead of the streak.
	if status, body := c.do("POST", "/api/v1/streak/claim", "", a, ""); status != 200 {
		t.Fatalf("claim: %d %v", status, body)
	}
	_, _ = st.Pool().Exec(ctx, `UPDATE player_streaks SET current = 3, last_day = last_day - 2, freezes = 1 WHERE user_id = $1`, id)
	_, p := c.do("GET", "/api/v1/progress", "", a, "")
	sk := p["streak"].(map[string]any)
	if sk["broken"] != false || sk["freezeNeeded"].(float64) != 1 || sk["nextDay"].(float64) != 4 {
		t.Fatalf("frozen streak: %v", sk)
	}
	time.Sleep(600 * time.Millisecond)
	if status, body := c.do("POST", "/api/v1/streak/claim", "", a, ""); status != 200 || body["streak"].(map[string]any)["freezes"].(float64) != 0 {
		t.Fatalf("claim with freeze: %d %v", status, body)
	}
	// Two missed days with no freeze left: broken.
	_, _ = st.Pool().Exec(ctx, `UPDATE player_streaks SET last_day = last_day - 3 WHERE user_id = $1`, id)
	if _, p := c.do("GET", "/api/v1/progress", "", a, ""); p["streak"].(map[string]any)["broken"] != true {
		t.Fatalf("should be broken: %v", p["streak"])
	}

	// Vacation: shield, no raids, out of the night, then a cooldown.
	if status, _ := c.do("POST", "/api/v1/vacation", `{"days":20}`, a, ""); status != 400 {
		t.Fatalf("too long: %d", status)
	}
	status, v := c.do("POST", "/api/v1/vacation", `{"days":3}`, a, "")
	if status != 200 || v["active"] != true {
		t.Fatalf("start: %d %v", status, v)
	}
	var shield *time.Time
	_ = st.Pool().QueryRow(ctx, `SELECT shield_until FROM hideouts WHERE user_id = $1`, id).Scan(&shield)
	if shield == nil || shield.Before(time.Now().Add(71*time.Hour)) {
		t.Fatalf("shield: %v", shield)
	}
	if status, body := c.do("POST", "/api/v1/raids/00000000-0000-0000-0000-000000000001/attack", "", a, ""); status != 409 || body["code"] != "ON_VACATION" {
		t.Fatalf("raid on vacation: %d %v", status, body)
	}
	_, _ = st.Pool().Exec(ctx, `UPDATE admissions SET status = 'ACTIVE' WHERE user_id = $1`, id)
	ids, err := st.ListActivePlayerIDs(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, x := range ids {
		if x == id {
			t.Fatalf("player on vacation is in the night")
		}
	}
	if status, v := c.do("POST", "/api/v1/vacation/end", "", a, ""); status != 200 || v["active"] != false || v["nextAllowedAt"] == nil {
		t.Fatalf("end: %d %v", status, v)
	}
	_ = st.Pool().QueryRow(ctx, `SELECT shield_until FROM hideouts WHERE user_id = $1`, id).Scan(&shield)
	if shield != nil && shield.After(time.Now().Add(time.Minute)) {
		t.Fatalf("shield not lifted: %v", shield)
	}
	if status, body := c.do("POST", "/api/v1/vacation", `{"days":3}`, a, ""); status != 409 || body["code"] != "VACATION_COOLDOWN" {
		t.Fatalf("cooldown: %d %v", status, body)
	}
}

func TestComebackGift(t *testing.T) {
	ctx := context.Background()
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	a := c.signup("back-a")
	c.do("GET", "/api/v1/hideout", "", a, "")
	time.Sleep(300 * time.Millisecond)
	// Away for 6 days.
	_, _ = st.Pool().Exec(ctx, `DELETE FROM player_days`)
	_, _ = st.Pool().Exec(ctx, `INSERT INTO player_days (user_id, day) SELECT id, CURRENT_DATE - 7 FROM users WHERE username = 'back-a'`)
	c2 := newPenguinClient(t, st) // a fresh server forgets who it saw today
	c2.do("GET", "/api/v1/home", "", a, "")
	var fish, away int
	for i := 0; i < 20; i++ {
		time.Sleep(100 * time.Millisecond)
		if st.Pool().QueryRow(ctx, `SELECT fish, days_away FROM comeback_gifts`).Scan(&fish, &away) == nil {
			break
		}
	}
	if away != 6 || fish != 800 {
		t.Fatalf("gift: fish %d away %d", fish, away)
	}
}
