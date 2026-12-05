package match

import "math"

// Glicko-2 rating (Glickman 2012). One fight night is one rating period.
// The hidden rating drives matchmaking; players see league points.
const (
	GlickoStart  = 1000.0 // matches ratings.mmr DEFAULT
	GlickoRDMax  = 350.0
	GlickoRDMin  = 50.0
	GlickoVol    = 0.06
	GlickoTau    = 0.5
	glickoScale  = 173.7178
	glickoEpsTol = 0.000001
)

// Glicko is one player's rating state.
type Glicko struct {
	Rating float64
	RD     float64
	Vol    float64
}

// NewGlicko is the starting state for a new fighter.
func NewGlicko() Glicko { return Glicko{Rating: GlickoStart, RD: GlickoRDMax, Vol: GlickoVol} }

// Idle widens RD for nights without a fight, so a returning player moves
// quickly back to their real level.
func (g Glicko) Idle(nights int) Glicko {
	if nights <= 0 {
		return g
	}
	phi := g.RD / glickoScale
	phi = math.Sqrt(phi*phi + float64(nights)*g.Vol*g.Vol)
	g.RD = math.Min(phi*glickoScale, GlickoRDMax)
	return g
}

func gFn(phi float64) float64 { return 1 / math.Sqrt(1+3*phi*phi/(math.Pi*math.Pi)) }

// Expected is the chance that g beats opp.
func (g Glicko) Expected(opp Glicko) float64 {
	mu, muJ := (g.Rating-GlickoStart)/glickoScale, (opp.Rating-GlickoStart)/glickoScale
	return 1 / (1 + math.Exp(-gFn(opp.RD/glickoScale)*(mu-muJ)))
}

// Update applies one fight (score 1 win, 0.5 draw, 0 loss) as a period.
func (g Glicko) Update(opp Glicko, score float64) Glicko {
	mu := (g.Rating - GlickoStart) / glickoScale
	phi := g.RD / glickoScale
	muJ := (opp.Rating - GlickoStart) / glickoScale
	phiJ := opp.RD / glickoScale

	gj := gFn(phiJ)
	e := 1 / (1 + math.Exp(-gj*(mu-muJ)))
	v := 1 / (gj * gj * e * (1 - e))
	delta := v * gj * (score - e)

	// New volatility (Illinois algorithm).
	a := math.Log(g.Vol * g.Vol)
	f := func(x float64) float64 {
		ex := math.Exp(x)
		num := ex * (delta*delta - phi*phi - v - ex)
		den := 2 * math.Pow(phi*phi+v+ex, 2)
		return num/den - (x-a)/(GlickoTau*GlickoTau)
	}
	A := a
	var B float64
	if delta*delta > phi*phi+v {
		B = math.Log(delta*delta - phi*phi - v)
	} else {
		k := 1.0
		for f(a-k*GlickoTau) < 0 {
			k++
		}
		B = a - k*GlickoTau
	}
	fA, fB := f(A), f(B)
	for i := 0; math.Abs(B-A) > glickoEpsTol && i < 100; i++ {
		C := A + (A-B)*fA/(fB-fA)
		fC := f(C)
		if fC*fB <= 0 {
			A, fA = B, fB
		} else {
			fA /= 2
		}
		B, fB = C, fC
	}
	vol := math.Exp(A / 2)

	phiStar := math.Sqrt(phi*phi + vol*vol)
	phiNew := 1 / math.Sqrt(1/(phiStar*phiStar)+1/v)
	muNew := mu + phiNew*phiNew*gj*(score-e)

	rd := math.Max(math.Min(phiNew*glickoScale, GlickoRDMax), GlickoRDMin)
	return Glicko{Rating: muNew*glickoScale + GlickoStart, RD: rd, Vol: vol}
}

// LeaguePointsDelta is the visible league change for one fight: a win is
// worth +20..+30 (more for an upset), a loss costs 15..25 (more when you
// were the favourite), a draw moves a few points toward the underdog.
func LeaguePointsDelta(expected, score float64) int {
	switch {
	case score >= 1:
		return int(math.Round(20 + 10*(1-expected)))
	case score <= 0:
		return -int(math.Round(15 + 10*expected))
	default:
		return int(math.Round(10 * (0.5 - expected)))
	}
}
