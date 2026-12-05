package integrity

import (
	"reflect"
	"testing"
)

func TestBuildClusters(t *testing.T) {
	links := []Link{
		{A: "c", B: "b", Reason: "REFERRAL"},
		{A: "b", B: "a", Reason: "WALLET"},
		{A: "x", B: "y", Reason: "IP"},
		{A: "z", B: "z", Reason: "IP"}, // self-link ignored
	}
	got := Build(links)
	want := []Cluster{
		{ID: "a", Members: []string{"a", "b", "c"}, Reasons: []string{"REFERRAL", "WALLET"}},
		{ID: "x", Members: []string{"x", "y"}, Reasons: []string{"IP"}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %+v", got)
	}
}

func TestIPLinksSkipCrowdedIPs(t *testing.T) {
	links := IPLinks(map[string][]string{
		"home":   {"a", "b"},
		"mobile": {"c", "d", "e", "f"}, // carrier NAT: links nobody
		"solo":   {"g"},
	})
	if len(links) != 1 || links[0].A != "a" || links[0].B != "b" {
		t.Fatalf("links = %+v", links)
	}
}

func TestTankWatch(t *testing.T) {
	var h []NightResult
	add := func(night, u, o, res string) {
		h = append(h, NightResult{Night: night, UserID: u, Opponent: o, Result: res})
	}
	for i, n := range []string{"01", "02", "03", "04", "05", "06"} {
		opp := "w"
		if i < 4 {
			opp = "o" + n
		}
		add(n, "t", opp, "LOSS")
		add(n, opp, "t", "WIN")
	}
	flags := TankWatch("06", h, func(a, b string) bool { return a == "t" && b == "w" })
	kinds := map[string]bool{}
	for _, f := range flags {
		kinds[f.Kind] = true
	}
	if !kinds[FlagRepeatLoss] || !kinds[FlagLossStreak] || !kinds[FlagSharedIPFight] || len(flags) != 3 {
		t.Fatalf("flags = %+v", flags)
	}
	// Nobody fought on another night: no flags.
	if f := TankWatch("07", h, nil); len(f) != 0 {
		t.Fatalf("flags for a night with no fights: %+v", f)
	}
}
