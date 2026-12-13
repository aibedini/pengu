package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	adminsvc "pengu/internal/admin"
	"pengu/internal/httpapi"
)

func TestRetentionAndFunnel(t *testing.T) {
	st := newTestStore(t)
	router, token := provisionAdminSessionOn(t, st, adminsvc.RoleReadOnly)
	ctx := context.Background()
	_ = httpapi.FunnelOrder

	// Two players signed up 8 days ago; one came back the next day and a
	// week later, the other never came back.
	var a, b string
	if err := st.Pool().QueryRow(ctx, `INSERT INTO users (username, password_hash, referral_code, created_at) VALUES ('ret-a','x','RETAAA', now() - interval '8 days') RETURNING id`).Scan(&a); err != nil {
		t.Fatal(err)
	}
	if err := st.Pool().QueryRow(ctx, `INSERT INTO users (username, password_hash, referral_code, created_at) VALUES ('ret-b','x','RETBBB', now() - interval '8 days') RETURNING id`).Scan(&b); err != nil {
		t.Fatal(err)
	}
	signup := time.Now().UTC().AddDate(0, 0, -8).Format("2006-01-02")
	for _, d := range []int{0, 1, 7} {
		if _, err := st.Pool().Exec(ctx, `INSERT INTO player_days (user_id, day) VALUES ($1, $2::date + $3::int)`, a, signup, d); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := st.Pool().Exec(ctx, `INSERT INTO funnel_steps (user_id, step) VALUES ($1, 'build_started')`, a); err != nil {
		t.Fatal(err)
	}

	req := httptest.NewRequest(http.MethodGet, "/admin/v1/analytics/retention", nil)
	req.AddCookie(&http.Cookie{Name: httpapi.AdminSessionCookieName, Value: token})
	rr := httptest.NewRecorder()
	router.ServeHTTP(rr, req)
	if rr.Code != 200 {
		t.Fatalf("retention: %d %s", rr.Code, rr.Body.String())
	}
	var out struct {
		Retention []struct {
			Day     int     `json:"day"`
			Cohort  int64   `json:"cohort"`
			Percent float64 `json:"percent"`
		} `json:"retention"`
		Funnel []struct {
			Stage string `json:"stage"`
			Users int64  `json:"users"`
		} `json:"funnel"`
	}
	if err := json.Unmarshal(rr.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	if len(out.Retention) != 3 || out.Retention[0].Cohort != 2 || out.Retention[0].Percent != 50 || out.Retention[1].Percent != 50 {
		t.Fatalf("retention: %+v", out.Retention)
	}
	got := map[string]int64{}
	for _, f := range out.Funnel {
		got[f.Stage] = f.Users
	}
	if got["signup"] != 2 || got["build_started"] != 1 {
		t.Fatalf("funnel: %+v", out.Funnel)
	}
}

func TestActivityIsRecorded(t *testing.T) {
	st := newTestStore(t)
	c := newPenguinClient(t, st)
	cookie := c.signup("active-player")
	c.do("GET", "/api/v1/home", "", cookie, "")
	c.do("GET", "/api/v1/home", "", cookie, "")
	var n int
	for i := 0; i < 50 && n == 0; i++ {
		time.Sleep(20 * time.Millisecond)
		_ = st.Pool().QueryRow(context.Background(), `SELECT count(*) FROM player_days pd JOIN users u ON u.id = pd.user_id WHERE u.username = 'active-player'`).Scan(&n)
	}
	if n != 1 {
		t.Fatalf("player_days rows: %d", n)
	}
}
