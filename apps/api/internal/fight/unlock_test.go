package fight

import "testing"

func TestUnlockLadder(t *testing.T) {
	u, steps := UnlocksFor(1, 0, 0)
	if u.Feint || u.Finishers || len(steps) != 2 {
		t.Fatalf("fresh fighter: %+v", u)
	}
	b := DefaultBuild("x") // has FEINT
	if u.Check(b) != ErrLocked {
		t.Fatal("feint should be locked")
	}
	fit := u.Fit(b)
	if u.Check(fit) != nil || fit.Plan != [3]Card{CardGuard, CardRush, CardRush} {
		t.Fatalf("fit = %+v", fit.Plan)
	}
	if u2, _ := UnlocksFor(1, 0, FeintStreetFights); !u2.Feint || u2.Finishers {
		t.Fatalf("after 2 street fights: %+v", u2)
	}
	if u3, _ := UnlocksFor(1, 1, 0); !u3.Feint || !u3.Finishers {
		t.Fatalf("after a night fight: %+v", u3)
	}
	if u4, _ := UnlocksFor(UnlockAllLevel, 0, 0); !u4.Feint || !u4.Finishers {
		t.Fatalf("level 3: %+v", u4)
	}
	if got := Newly(u, Unlocks{Feint: true}); len(got) != 1 || got[0] != UnlockFeint {
		t.Fatalf("newly = %v", got)
	}
}
