package match

import (
	"math"
	"testing"
)

// The worked example from Glickman's Glicko-2 paper, one game at a time
// is not the paper's batch, so check the direction and bounds instead,
// plus the paper's single-period expectations for g and E.
func TestGlickoUpdate(t *testing.T) {
	p := Glicko{Rating: 1500, RD: 200, Vol: 0.06}
	opp := Glicko{Rating: 1400, RD: 30, Vol: 0.06}
	if e := p.Expected(opp); math.Abs(e-0.639) > 0.01 {
		t.Fatalf("expected %.3f, want ~0.639", e)
	}
	win := p.Update(opp, 1)
	loss := p.Update(opp, 0)
	if win.Rating <= p.Rating || loss.Rating >= p.Rating {
		t.Fatalf("direction wrong: win %.1f loss %.1f", win.Rating, loss.Rating)
	}
	if win.RD >= p.RD || win.RD < GlickoRDMin {
		t.Fatalf("RD should shrink within bounds: %.1f", win.RD)
	}
	if idle := win.Idle(30); idle.RD <= win.RD || idle.RD > GlickoRDMax {
		t.Fatalf("idle RD %.1f", idle.RD)
	}
	// A new player moves a lot; a settled one moves little.
	newbie := NewGlicko().Update(NewGlicko(), 1)
	vet := Glicko{Rating: GlickoStart, RD: 50, Vol: 0.06}.Update(Glicko{Rating: GlickoStart, RD: 50, Vol: 0.06}, 1)
	if newbie.Rating-GlickoStart < 3*(vet.Rating-GlickoStart) {
		t.Fatalf("newbie %.1f vs veteran %.1f", newbie.Rating, vet.Rating)
	}
}

func TestLeaguePointsDelta(t *testing.T) {
	if d := LeaguePointsDelta(0.5, 1); d != 25 {
		t.Fatalf("even win %d", d)
	}
	if d := LeaguePointsDelta(0.9, 0); d != -24 {
		t.Fatalf("favourite loss %d", d)
	}
	if d := LeaguePointsDelta(0.1, 1); d != 29 {
		t.Fatalf("upset win %d", d)
	}
}
