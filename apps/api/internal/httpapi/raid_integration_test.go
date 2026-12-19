package httpapi_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"pengu/internal/hideout"
)

func TestCrewHireAndAssign(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookie := c.signup("crewboss")
	c.do("GET", "/api/v1/hideout", "", cookie, "")

	status, body := c.do("POST", "/api/v1/hideout/crew/hire", `{"count":10}`, cookie, "")
	if status != 200 {
		t.Fatalf("hire: %d %v", status, body)
	}
	crew := body["crew"].(map[string]any)
	if crew["total"].(float64) != 10 || crew["idle"].(float64) != 10 || crew["cap"].(float64) != 20 {
		t.Fatalf("crew after hire = %v", crew)
	}
	if fish := goodAmount(t, body, hideout.Fish); fish > hideout.StartingFish-250+1 {
		t.Fatalf("hire not paid: %d fish", fish)
	}
	if status, body := c.do("POST", "/api/v1/hideout/crew/hire", `{"count":11}`, cookie, ""); status != 409 || body["code"] != "CREW_HOUSING_FULL" {
		t.Fatalf("over cap: %d %v", status, body)
	}
	status, body = c.do("PUT", "/api/v1/hideout/crew", `{"jobs":{"fishers":6,"accountants":2,"muscle":1,"lookouts":1}}`, cookie, "")
	if status != 200 {
		t.Fatalf("assign: %d %v", status, body)
	}
	// 30 base + 6 fishers × 3 × morale 80+2-2=80% = 14 → 44 fish/h; 2 accountants → 1 know-how/h.
	for _, raw := range body["goods"].([]any) {
		if g := raw.(map[string]any); g["key"] == "fish" && g["perHour"].(float64) != 44 {
			t.Fatalf("fish/h with crew = %v", g["perHour"])
		}
	}
	if body["knowhow"].(map[string]any)["perHour"].(float64) != 1 {
		t.Fatalf("know-how/h = %v", body["knowhow"])
	}
	time.Sleep(time.Second)
	if status, body := c.do("PUT", "/api/v1/hideout/crew", `{"jobs":{"fishers":11}}`, cookie, ""); status != 409 {
		t.Fatalf("assign more than crew: %d %v", status, body)
	}
	if status, body := c.do("POST", "/api/v1/hideout/crew/dismiss", `{"count":1}`, cookie, ""); status != 409 {
		t.Fatalf("dismiss with no idle crew: %d %v", status, body)
	}
}

func TestRaidAndScout(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	att := c.signup("raider")
	def := c.signup("victim")
	c.do("GET", "/api/v1/hideout", "", att, "")
	c.do("GET", "/api/v1/hideout", "", def, "")
	ctx := context.Background()
	var attID, defID, defHideout string
	if err := st.Pool().QueryRow(ctx, `SELECT id FROM users WHERE username = 'raider'`).Scan(&attID); err != nil {
		t.Fatal(err)
	}
	if err := st.Pool().QueryRow(ctx, `SELECT u.id, h.id FROM users u JOIN hideouts h ON h.user_id = u.id WHERE u.username = 'victim'`).Scan(&defID, &defHideout); err != nil {
		t.Fatal(err)
	}

	// New families are protected.
	if status, body := c.do("POST", "/api/v1/raids/"+defHideout+"/attack", "", att, ""); status != 409 || body["code"] != "INVALID_TARGET" {
		t.Fatalf("raid at HQ 1: %d %v", status, body)
	}
	if _, err := st.ExecForTest(ctx, `UPDATE hideout_buildings SET level = 4 WHERE building = 'headquarters';
		UPDATE hideouts SET fish_milli = 2000000, crew_total = 40;
		UPDATE hideouts SET crew_muscle = 30, crew_lookouts = 5 WHERE user_id = (SELECT id FROM users WHERE username = 'raider');
		UPDATE hideouts SET crew_muscle = 5, crew_lookouts = 5 WHERE user_id = (SELECT id FROM users WHERE username = 'victim')`); err != nil {
		t.Fatal(err)
	}
	status, body := c.do("GET", "/api/v1/raids", "", att, "")
	if status != 200 || !body["canRaid"].(bool) || len(body["targets"].([]any)) != 1 {
		t.Fatalf("raid board: %d %v", status, body)
	}

	svc := hideout.New(st.Pool())
	sc, err := svc.WithRoll(func() float64 { return 0 }).Scout(ctx, attID, defHideout, "")
	if err != nil || !sc.Success || sc.Report == nil || sc.Report.Muscle != 5 || sc.Report.Goods["fish"] < 1999 {
		t.Fatalf("scout = %+v, %v", sc, err)
	}
	sc, err = svc.WithRoll(func() float64 { return 0.999 }).Scout(ctx, attID, defHideout, "")
	if err != nil || sc.Success {
		t.Fatalf("failed scout = %+v, %v", sc, err)
	}

	// Deep mission: buildings and research too.
	sc, err = svc.WithRoll(func() float64 { return 0 }).Scout(ctx, attID, defHideout, "deep")
	if err != nil || !sc.Success || sc.Mission != "deep" || sc.Report.Buildings["headquarters"] != 4 {
		t.Fatalf("deep = %+v, %v", sc, err)
	}
	// Sabotage needs 5 lookouts and a radio room.
	_, _ = st.Pool().Exec(ctx, `UPDATE hideouts SET crew_lookouts = 6 WHERE user_id = $1`, attID)
	if _, err := svc.WithRoll(func() float64 { return 0 }).Scout(ctx, attID, defHideout, "sabotage"); !errors.Is(err, hideout.ErrNeedsRadioRoom) {
		t.Fatalf("sabotage without radio room: %v", err)
	}
	_, _ = st.Pool().Exec(ctx, `INSERT INTO hideout_buildings (hideout_id, slot, building, level)
		SELECT id, 20, 'radio_room', 1 FROM hideouts WHERE user_id = $1`, attID)
	sc, err = svc.WithRoll(func() float64 { return 0 }).Scout(ctx, attID, defHideout, "sabotage")
	if err != nil || !sc.Success || sc.Report.SabotagedUntil == nil {
		t.Fatalf("sabotage = %+v, %v", sc, err)
	}
	if _, err := svc.Scout(ctx, attID, defHideout, "nope"); !errors.Is(err, hideout.ErrUnknownMission) {
		t.Fatalf("unknown mission: %v", err)
	}

	res, err := svc.WithRoll(func() float64 { return 0 }).Raid(ctx, attID, defHideout)
	if err != nil || !res.Won {
		t.Fatalf("raid = %+v, %v", res, err)
	}
	// Defender: 2000 fish, 600 protected (HQ... stash 0 → 300) → 1700 exposed; carry 30 × 25 = 750.
	if res.DefensePower != 85 { // 4 × 10 + 5 × 12 = 100, cut 15% by the sabotage
		t.Fatalf("sabotaged defence = %d", res.DefensePower)
	}
	if res.Loot["fish"] != 750 || res.MuscleLost != 3 || res.DefenderLost != 1 {
		t.Fatalf("raid result = %+v", res)
	}
	var defFish int64
	var defMuscle int
	var shield *time.Time
	if err := st.Pool().QueryRow(ctx, `SELECT fish_milli, crew_muscle, shield_until FROM hideouts WHERE id = $1`, defHideout).
		Scan(&defFish, &defMuscle, &shield); err != nil {
		t.Fatal(err)
	}
	if defFish > 1251*1000 || defMuscle != 4 || shield == nil {
		t.Fatalf("defender after raid: fish %d muscle %d shield %v", defFish, defMuscle, shield)
	}
	if _, err := svc.Raid(ctx, attID, defHideout); err == nil {
		t.Fatal("second raid allowed during cooldown/shield")
	}
	var n int
	if err := st.Pool().QueryRow(ctx, `SELECT count(*) FROM notifications WHERE user_id = $1 AND kind IN ('raided', 'scout_caught')`, defID).Scan(&n); err != nil || n != 2 {
		t.Fatalf("defender notifications = %d (%v)", n, err)
	}
	if status, body := c.do("GET", "/api/v1/raids", "", def, ""); status != 200 || len(body["raids"].([]any)) != 1 {
		t.Fatalf("defender board: %d %v", status, body)
	}
}
