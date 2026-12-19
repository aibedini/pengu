package httpapi_test

import (
	"context"
	"testing"
)

func TestHallOfFameAndTitles(t *testing.T) {
	ctx := context.Background()
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	a := c.signup("fame-a")
	b := c.signup("fame-b")
	c.do("GET", "/api/v1/hideout", "", a, "")
	c.do("GET", "/api/v1/hideout", "", b, "")
	_, _ = st.Pool().Exec(ctx, `UPDATE admissions SET status = 'ACTIVE'`)
	_, _ = st.Pool().Exec(ctx, `UPDATE hideouts SET district_id = 1`)
	// Season 1 closed with fame-a on top.
	_, _ = st.Pool().Exec(ctx, `INSERT INTO season_standings (season, user_id, points, wins)
		SELECT 1, id, CASE username WHEN 'fame-a' THEN 900 ELSE 400 END, 10 FROM users WHERE username LIKE 'fame-%'`)
	if _, err := st.CloseSeason(ctx, 1); err != nil {
		t.Fatal(err)
	}
	status, h := c.do("GET", "/api/v1/hall-of-fame", "", b, "")
	if status != 200 {
		t.Fatalf("hall: %d %v", status, h)
	}
	seasons := h["seasons"].([]any)
	if len(seasons) != 1 || seasons[0].(map[string]any)["top"].([]any)[0].(map[string]any)["username"] != "fame-a" {
		t.Fatalf("seasons: %v", h)
	}
	var frames int
	_ = st.Pool().QueryRow(ctx, `SELECT count(*) FROM player_cosmetics WHERE key = 'frame_champion'`).Scan(&frames)
	if frames != 1 {
		t.Fatalf("champion frame: %d", frames)
	}
	// The title shows in chat and on the profile.
	c.do("POST", "/api/v1/district-chat", `{"body":"سلام"}`, a, "")
	_, room := c.do("GET", "/api/v1/district-chat", "", b, "")
	look, _ := room["looks"].(map[string]any)["fame-a"].(map[string]any)
	if look == nil || look["title"].(map[string]any)["kind"] != "champion" {
		t.Fatalf("chat looks: %v", room)
	}
	if _, p := c.do("GET", "/api/v1/players/fame-a", "", b, ""); p["title"] == nil {
		t.Fatalf("profile title: %v", p)
	}
}
