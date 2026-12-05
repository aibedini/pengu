// Package fight implements PENGU's deterministic, server-authoritative
// fight engine (v2). Simulate is a pure function: same seed + same builds
// produce byte-for-byte identical events. No time, no global rand.
//
// v2 is built for fights with real-money stakes, so only the player's own
// decisions decide a fight:
//
//   - Every fighter spends exactly StatBudget points on power, guard,
//     speed and tactics (StatMin..StatMax each). Items, coins, buildings,
//     research and prep points add nothing.
//   - A three-card plan: one card (RUSH, GUARD or FEINT) per phase of the
//     fight. The cards beat each other like rock-paper-scissors; the
//     winning card gives a modest edge for that phase, never a sure win.
//   - One finisher per fight, fired when a trigger the player picked is met.
//   - Up to three perks from a fixed list, unlocked by level (PerkSlots).
//   - Up to MaxExchanges exchanges, fatigue from FatigueFrom, then judges.
package fight

import (
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"fmt"
	"math"
)

// ConfigVersion is stamped on every fight row; bump when mechanics change.
const ConfigVersion = "v2.0.0"

// --- mechanics constants (ConfigVersion v2.0.0) ---

const (
	StatBudget = 40
	StatMin    = 4
	StatMax    = 18

	MaxExchanges = 15
	FatigueFrom  = 12   // fatigue starts at this exchange
	FatigueStep  = 0.10 // +10% damage per fatigued exchange

	BaseHP     = 180
	HPPerGuard = 7

	DamageBase     = 16
	DamagePerPower = 1.2
	DamageSpread   = 0.10 // damage roll in [1-spread, 1+spread]
	ArmorScale     = 2    // damage x 100/(100 + ArmorScale*guard)

	HitBase    = 0.66
	HitPerDiff = 0.03 // per point of attacker tactics over defender speed
	HitMin     = 0.50
	HitMax     = 0.95

	CritBase        = 0.05
	CritPerTactics  = 0.025
	CritMax         = 0.40
	CritMultiplier  = 1.6
	CritArmorIgnore = 0.75 // a crit goes through 75% of the defender's guard
	ParryPerTactics = 0.01 // reading the opponent: tactics raises GUARD parry chance

	InitiativeRoll = 10 // initiative = speed + [0, InitiativeRoll)

	// Cards.
	RushDamage       = 1.25
	RushExposed      = 0.05 // the opponent hits a rushing fighter more often
	GuardTaken       = 0.70
	GuardDealt       = 0.85
	GuardParryChance = 0.10
	ParryDamage      = 0.50 // share of the blocked hit sent back
	FeintArmorIgnore = 0.50
	FeintAccuracy    = 0.05

	// The fighter whose card beats the other's card this phase.
	EdgeDamage   = 1.25
	EdgeAccuracy = 0.10

	// Finisher.
	FinisherMultiplier  = 2.0
	FinisherParryChance = 0.50

	// Perks.
	IceBladeChance       = 0.25
	IceBladeExchanges    = 2
	IceBladeAccuracy     = 0.05
	IceBladeSlow         = 5
	DeepCutChance        = 0.12
	DeepCutExchanges     = 3
	DeepCutPerTick       = 0.02
	FirstStrikeAccuracy  = 0.05
	WallReduction        = 0.20
	FirstStrikeExchanges = 4 // the whole first phase
	SecondWindBelow      = 0.25
	SecondWindHeal       = 0.04
	ThickSkinCrit        = 1.45
	HunterCrit           = 0.08
	CoolHeadAccuracy     = 0.05
	RageBelow            = 0.30
	RageDamage           = 1.15
)

// Card is one phase of a fighter's plan.
type Card string

const (
	CardRush  Card = "RUSH"
	CardGuard Card = "GUARD"
	CardFeint Card = "FEINT"
)

// Cards lists every card in display order.
var Cards = []Card{CardRush, CardGuard, CardFeint}

// Beats reports whether card a beats card b: RUSH > FEINT > GUARD > RUSH.
func Beats(a, b Card) bool {
	return (a == CardRush && b == CardFeint) ||
		(a == CardFeint && b == CardGuard) ||
		(a == CardGuard && b == CardRush)
}

// Trigger is when a fighter's finisher fires.
type Trigger string

const (
	TriggerOpponentLow Trigger = "OPPONENT_HP_BELOW_30" // opponent under 30% HP
	TriggerSelfLow     Trigger = "SELF_HP_BELOW_40"     // own HP under 40%
	TriggerExchange6   Trigger = "EXCHANGE_6"           // on exchange 6
)

// Triggers lists every finisher trigger.
var Triggers = []Trigger{TriggerOpponentLow, TriggerSelfLow, TriggerExchange6}

// Perk is one small, always-implemented fight trait.
type Perk string

const (
	PerkIceBlade    Perk = "ICE_BLADE"    // 25% on hit: opponent -5 initiative and -0.05 accuracy for 2 exchanges
	PerkDeepCut     Perk = "DEEP_CUT"     // 12% on hit: bleed 2% max HP for 3 exchanges
	PerkWall        Perk = "WALL"         // the first hit taken does 20% less
	PerkSecondWind  Perk = "SECOND_WIND"  // once, under 25% HP: heal 4% max HP
	PerkFirstStrike Perk = "FIRST_STRIKE" // strike first and +0.05 accuracy in phase 1
	PerkThickSkin   Perk = "THICK_SKIN"   // crits taken x1.45 instead of x1.6
	PerkHunter      Perk = "HUNTER"       // +8% crit while the opponent has less HP% than you
	PerkCoolHead    Perk = "COOL_HEAD"    // +0.05 accuracy in the last phase
	PerkRage        Perk = "RAGE"         // once under 30% HP: +15% damage for the rest of the fight
)

// Perks lists every perk.
var Perks = []Perk{PerkIceBlade, PerkDeepCut, PerkWall, PerkSecondWind, PerkFirstStrike,
	PerkThickSkin, PerkHunter, PerkCoolHead, PerkRage}

// PerkSlots is how many perks a fighter of this level may bring.
func PerkSlots(level int) int {
	switch {
	case level >= 6:
		return 3
	case level >= 3:
		return 2
	default:
		return 1
	}
}

// Results from the perspective of build A (the PLAYER side).
const (
	Win  = "WIN"
	Loss = "LOSS"
	Draw = "DRAW"
)

// Build is everything the player decided for a fight.
type Build struct {
	UserID   string  `json:"-"`
	Power    int     `json:"power"`
	Guard    int     `json:"guard"`
	Speed    int     `json:"speed"`
	Tactics  int     `json:"tactics"`
	Plan     [3]Card `json:"plan"`
	Finisher Trigger `json:"finisher"`
	Perks    []Perk  `json:"perks"`
}

// DefaultBuild is used for players who never saved a build.
func DefaultBuild(userID string) Build {
	return Build{
		UserID: userID, Power: 10, Guard: 10, Speed: 10, Tactics: 10,
		Plan:     [3]Card{CardGuard, CardFeint, CardRush},
		Finisher: TriggerOpponentLow,
		Perks:    []Perk{},
	}
}

// Validation errors (the API maps them to 400).
var (
	ErrBudget  = errors.New("stats must add up to the budget")
	ErrStat    = errors.New("stat out of range")
	ErrCard    = errors.New("unknown card")
	ErrTrigger = errors.New("unknown finisher trigger")
	ErrPerk    = errors.New("unknown or repeated perk")
	ErrTooMany = errors.New("too many perks for this level")
)

// Validate checks a build for a fighter with perkSlots perk slots.
func (b Build) Validate(perkSlots int) error {
	for _, v := range []int{b.Power, b.Guard, b.Speed, b.Tactics} {
		if v < StatMin || v > StatMax {
			return ErrStat
		}
	}
	if b.Power+b.Guard+b.Speed+b.Tactics != StatBudget {
		return ErrBudget
	}
	for _, c := range b.Plan {
		if !validCard(c) {
			return ErrCard
		}
	}
	if !validTrigger(b.Finisher) {
		return ErrTrigger
	}
	if len(b.Perks) > perkSlots {
		return ErrTooMany
	}
	seen := map[Perk]bool{}
	for _, p := range b.Perks {
		if !validPerk(p) || seen[p] {
			return ErrPerk
		}
		seen[p] = true
	}
	return nil
}

// Normalize fits a stored build to the rules in force (e.g. after a level
// change or a rules update): an invalid build falls back to the default and
// extra perks are dropped. Used when a night snapshots builds.
func (b Build) Normalize(perkSlots int) Build {
	if len(b.Perks) > perkSlots {
		b.Perks = append([]Perk{}, b.Perks[:perkSlots]...)
	}
	if b.Perks == nil {
		b.Perks = []Perk{}
	}
	if b.Validate(perkSlots) != nil {
		d := DefaultBuild(b.UserID)
		return d
	}
	return b
}

func validCard(c Card) bool {
	for _, x := range Cards {
		if x == c {
			return true
		}
	}
	return false
}

func validTrigger(t Trigger) bool {
	for _, x := range Triggers {
		if x == t {
			return true
		}
	}
	return false
}

func validPerk(p Perk) bool {
	for _, x := range Perks {
		if x == p {
			return true
		}
	}
	return false
}

// CombatRating is the single number shown for a build. Every legal build
// has the same budget, so it only reflects level-free stat balance and is
// kept for display and matchmaking compatibility.
func CombatRating(b Build) int { return b.Power + b.Guard + b.Speed + b.Tactics }

// MaxHP computes a build's hit points.
func MaxHP(b Build) int { return BaseHP + b.Guard*HPPerGuard }

// PhaseOf returns the plan index (0..2) for an exchange (1-based).
func PhaseOf(exchange int) int {
	switch {
	case exchange <= 4:
		return 0
	case exchange <= 8:
		return 1
	default:
		return 2
	}
}

// Event is one deterministic replay event (contract FightEvent).
type Event struct {
	Seq   int            `json:"seq"`
	Type  string         `json:"type"`
	Actor string         `json:"actor"` // PLAYER, OPPONENT, SYSTEM
	Data  map[string]any `json:"data"`
}

// SideStats is a per-fighter tally used by Explain and the judges.
type SideStats struct {
	Hits           int  `json:"hits"`
	Misses         int  `json:"misses"`
	Crits          int  `json:"crits"`
	Parries        int  `json:"parries"`
	DamageDealt    int  `json:"damageDealt"`
	PhasesWon      int  `json:"phasesWon"` // phases where this side's card beat the other's
	FinisherUsed   bool `json:"finisherUsed"`
	FinisherLanded bool `json:"finisherLanded"`
	FirstStrikes   int  `json:"firstStrikes"`
}

// Outcome is the result of a simulation.
type Outcome struct {
	Result    string // WIN/LOSS/DRAW from A's perspective
	Events    []Event
	HPA       int
	HPB       int
	Exchanges int
	ByJudges  bool
	A         SideStats
	B         SideStats
}

// Seed derives a deterministic seed for a fight. nightSecret is the secret
// committed (by hash) before the night's fights; with it, anyone can
// re-derive the seed after the secret is revealed.
func Seed(nightSecret, fightID, userA, userB string) int64 {
	sum := sha256.Sum256([]byte("pengu-fight:" + ConfigVersion + ":" + nightSecret + ":" + fightID + ":" + userA + ":" + userB))
	return int64(binary.BigEndian.Uint64(sum[:8]))
}

// SecretHash is the public commitment to a night secret.
func SecretHash(nightSecret string) string {
	sum := sha256.Sum256([]byte("pengu-night:" + nightSecret))
	return fmt.Sprintf("%x", sum)
}

// prng is splitmix64 — tiny, fast, fully deterministic across platforms.
type prng struct{ s uint64 }

func newPRNG(seed int64) *prng { return &prng{s: uint64(seed)} }

func (r *prng) next() uint64 {
	r.s += 0x9E3779B97F4A7C15
	z := r.s
	z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9
	z = (z ^ (z >> 27)) * 0x94D049BB133111EB
	return z ^ (z >> 31)
}

// float returns a value in [0, 1).
func (r *prng) float() float64 { return float64(r.next()>>11) / (1 << 53) }

// intn returns a value in [0, n).
func (r *prng) intn(n int) int {
	if n <= 0 {
		return 0
	}
	return int(r.next() % uint64(n))
}

// --- engine v2 ---

type fighter struct {
	b     Build
	name  string // PLAYER / OPPONENT
	hp    int
	maxHP int
	perks map[Perk]bool
	stats *SideStats

	finisherUsed bool
	hitsTaken    int
	frozen       int
	bleed        int
	secondWind   bool
	raging       bool
}

func newFighter(b Build, name string, st *SideStats) *fighter {
	f := &fighter{b: b, name: name, hp: MaxHP(b), maxHP: MaxHP(b), perks: map[Perk]bool{}, stats: st}
	for _, p := range b.Perks {
		f.perks[p] = true
	}
	return f
}

func (f *fighter) hpPct() float64 { return float64(f.hp) / float64(f.maxHP) }

func clamp(v, lo, hi float64) float64 { return math.Max(lo, math.Min(hi, v)) }

// Simulate runs the deterministic v2 fight between A (PLAYER) and B
// (OPPONENT). Builds must already be valid (see Build.Normalize).
func Simulate(seed int64, a, b Build) Outcome {
	rng := newPRNG(seed)
	out := Outcome{}
	fa := newFighter(a, "PLAYER", &out.A)
	fb := newFighter(b, "OPPONENT", &out.B)

	seq := 0
	emit := func(typ, actor string, data map[string]any) {
		out.Events = append(out.Events, Event{Seq: seq, Type: typ, Actor: actor, Data: data})
		seq++
	}
	hp := func(data map[string]any) map[string]any {
		data["playerHp"], data["opponentHp"] = fa.hp, fb.hp
		data["playerMaxHp"], data["opponentMaxHp"] = fa.maxHP, fb.maxHP
		return data
	}
	other := func(f *fighter) *fighter {
		if f == fa {
			return fb
		}
		return fa
	}

	emit("ROUND", "SYSTEM", hp(map[string]any{"label": "fight start", "round": 1}))

	exchange := 0
	for exchange = 1; exchange <= MaxExchanges && fa.hp > 0 && fb.hp > 0; exchange++ {
		phase := PhaseOf(exchange)
		cardA, cardB := a.Plan[phase], b.Plan[phase]
		if exchange > 1 {
			emit("ROUND", "SYSTEM", map[string]any{"label": fmt.Sprintf("round %d", exchange), "round": exchange})
		}
		if exchange == 1 || exchange == 5 || exchange == 9 {
			emit("CARD", "PLAYER", map[string]any{"label": "card " + string(cardA), "card": string(cardA), "phase": phase + 1, "round": exchange})
			emit("CARD", "OPPONENT", map[string]any{"label": "card " + string(cardB), "card": string(cardB), "phase": phase + 1, "round": exchange})
			switch {
			case Beats(cardA, cardB):
				out.A.PhasesWon++
				emit("EDGE", "PLAYER", map[string]any{"label": "upper hand", "phase": phase + 1, "round": exchange})
			case Beats(cardB, cardA):
				out.B.PhasesWon++
				emit("EDGE", "OPPONENT", map[string]any{"label": "upper hand", "phase": phase + 1, "round": exchange})
			}
		}

		// Bleed ticks first.
		for _, f := range []*fighter{fa, fb} {
			if f.bleed > 0 && f.hp > 0 {
				tick := max(int(float64(f.maxHP)*DeepCutPerTick), 1)
				f.hp = max(f.hp-tick, 0)
				f.bleed--
				emit("BLEED", other(f).name, hp(map[string]any{"label": fmt.Sprintf("bleed %d", tick), "amount": tick, "round": exchange}))
			}
		}
		if fa.hp <= 0 || fb.hp <= 0 {
			break
		}

		// Initiative.
		initA := a.Speed + rng.intn(InitiativeRoll)
		initB := b.Speed + rng.intn(InitiativeRoll)
		if fa.frozen > 0 {
			initA -= IceBladeSlow
		}
		if fb.frozen > 0 {
			initB -= IceBladeSlow
		}
		aFirst := initA > initB || (initA == initB && rng.float() < 0.5)
		if exchange <= FirstStrikeExchanges && fa.perks[PerkFirstStrike] != fb.perks[PerkFirstStrike] {
			aFirst = fa.perks[PerkFirstStrike]
		}
		first, second := fa, fb
		if !aFirst {
			first, second = fb, fa
		}
		first.stats.FirstStrikes++

		strike := func(att, def *fighter) {
			if att.hp <= 0 || def.hp <= 0 {
				return
			}
			attCard, defCard := a.Plan[phase], b.Plan[phase]
			if att == fb {
				attCard, defCard = defCard, attCard
			}
			edge := Beats(attCard, defCard)

			// Finisher?
			finisher := false
			if !att.finisherUsed {
				switch att.b.Finisher {
				case TriggerOpponentLow:
					finisher = def.hpPct() < 0.30
				case TriggerSelfLow:
					finisher = att.hpPct() < 0.40
				case TriggerExchange6:
					finisher = exchange == 6
				}
			}
			if finisher {
				att.finisherUsed = true
				att.stats.FinisherUsed = true
				emit("FINISHER", att.name, map[string]any{"label": "finisher", "round": exchange})
				if defCard == CardGuard && rng.float() < FinisherParryChance {
					def.stats.Parries++
					emit("PARRY", def.name, hp(map[string]any{"label": "parried finisher", "round": exchange}))
					return
				}
			} else {
				hit := HitBase + HitPerDiff*float64(att.b.Tactics-def.b.Speed)
				if attCard == CardFeint {
					hit += FeintAccuracy
				}
				if defCard == CardRush {
					hit += RushExposed
				}
				if edge {
					hit += EdgeAccuracy
				}
				if att.frozen > 0 {
					hit -= IceBladeAccuracy
				}
				if phase == 0 && att.perks[PerkFirstStrike] {
					hit += FirstStrikeAccuracy
				}
				if phase == 2 && att.perks[PerkCoolHead] {
					hit += CoolHeadAccuracy
				}
				if rng.float() >= clamp(hit, HitMin, HitMax) {
					att.stats.Misses++
					emit("DODGE", def.name, map[string]any{"label": "dodged", "round": exchange})
					return
				}
			}

			dmg := (DamageBase + DamagePerPower*float64(att.b.Power)) * (1 - DamageSpread + 2*DamageSpread*rng.float())
			switch attCard {
			case CardRush:
				dmg *= RushDamage
			case CardGuard:
				dmg *= GuardDealt
			}
			if edge {
				dmg *= EdgeDamage
			}
			if att.raging {
				dmg *= RageDamage
			}
			if finisher {
				dmg *= FinisherMultiplier
			}
			if exchange >= FatigueFrom {
				dmg *= 1 + FatigueStep*float64(exchange-FatigueFrom+1)
			}
			crit := false
			if !finisher {
				critChance := CritBase + CritPerTactics*float64(att.b.Tactics)
				if att.perks[PerkHunter] && def.hpPct() < att.hpPct() {
					critChance += HunterCrit
				}
				if rng.float() < math.Min(critChance, CritMax+HunterCrit) {
					crit = true
					if def.perks[PerkThickSkin] {
						dmg *= ThickSkinCrit
					} else {
						dmg *= CritMultiplier
					}
				}
			}
			guard := float64(def.b.Guard)
			if attCard == CardFeint {
				guard *= 1 - FeintArmorIgnore
			}
			if crit {
				guard *= 1 - CritArmorIgnore
			}
			dmg *= 100 / (100 + ArmorScale*guard)

			if defCard == CardGuard {
				dmg *= GuardTaken
				if !finisher && rng.float() < GuardParryChance+ParryPerTactics*float64(def.b.Tactics) {
					back := max(int(dmg*ParryDamage), 1)
					att.hp = max(att.hp-back, 0)
					def.stats.Parries++
					def.stats.DamageDealt += back
					emit("COUNTER", def.name, hp(map[string]any{"label": "parry", "amount": back, "round": exchange}))
					return
				}
			}
			if def.perks[PerkWall] && def.hitsTaken == 0 {
				dmg *= 1 - WallReduction
				emit("PERK", def.name, map[string]any{"label": "perk WALL", "perk": string(PerkWall), "round": exchange})
			}

			amount := max(int(math.Round(dmg)), 1)
			def.hp = max(def.hp-amount, 0)
			def.hitsTaken++
			att.stats.Hits++
			att.stats.DamageDealt += amount
			if crit {
				att.stats.Crits++
			}
			if finisher {
				att.stats.FinisherLanded = true
			}
			label := "strike"
			if finisher {
				label = "finisher hit"
			}
			emit("ATTACK", att.name, map[string]any{"label": label, "round": exchange, "card": string(attCard)})
			emit("DAMAGE", att.name, hp(map[string]any{"amount": amount, "crit": crit, "round": exchange}))

			if def.hp <= 0 {
				return
			}
			if att.perks[PerkIceBlade] && rng.float() < IceBladeChance {
				def.frozen = IceBladeExchanges
				emit("FREEZE", att.name, map[string]any{"label": "froze opponent", "round": exchange})
			}
			if att.perks[PerkDeepCut] && def.bleed == 0 && rng.float() < DeepCutChance {
				def.bleed = DeepCutExchanges
				emit("BLEED", att.name, map[string]any{"label": "applied bleed", "round": exchange})
			}
			if def.perks[PerkSecondWind] && !def.secondWind && def.hpPct() < SecondWindBelow {
				def.secondWind = true
				heal := max(int(float64(def.maxHP)*SecondWindHeal), 1)
				def.hp = min(def.hp+heal, def.maxHP)
				emit("HEAL", def.name, hp(map[string]any{"label": "second wind", "amount": heal, "round": exchange}))
			}
			if def.perks[PerkRage] && !def.raging && def.hpPct() < RageBelow {
				def.raging = true
				emit("RAGE", def.name, map[string]any{"label": "rage +15% damage", "round": exchange})
			}
		}

		strike(first, second)
		strike(second, first)

		for _, f := range []*fighter{fa, fb} {
			if f.frozen > 0 {
				f.frozen--
			}
		}
	}
	out.Exchanges = min(exchange, MaxExchanges)
	out.HPA, out.HPB = fa.hp, fb.hp

	switch {
	case fb.hp <= 0 && fa.hp > 0:
		out.Result = Win
	case fa.hp <= 0 && fb.hp > 0:
		out.Result = Loss
	case fa.hp <= 0 && fb.hp <= 0:
		out.Result = Draw
	default:
		// Judges: the bigger share of the opponent's HP taken wins, then
		// more landed hits; only an exact tie on both is a draw.
		out.ByJudges = true
		takenByA := float64(fb.maxHP-fb.hp) / float64(fb.maxHP)
		takenByB := float64(fa.maxHP-fa.hp) / float64(fa.maxHP)
		switch {
		case takenByA > takenByB:
			out.Result = Win
		case takenByB > takenByA:
			out.Result = Loss
		case out.A.Hits > out.B.Hits:
			out.Result = Win
		case out.B.Hits > out.A.Hits:
			out.Result = Loss
		default:
			out.Result = Draw
		}
		emit("JUDGES", "SYSTEM", hp(map[string]any{"label": "judges decision", "result": out.Result}))
	}
	emit("END", "SYSTEM", hp(map[string]any{"label": out.Result}))
	return out
}

// Mirror returns the outcome from B's perspective.
func Mirror(o Outcome) Outcome {
	m := o
	m.HPA, m.HPB = o.HPB, o.HPA
	m.A, m.B = o.B, o.A
	switch o.Result {
	case Win:
		m.Result = Loss
	case Loss:
		m.Result = Win
	}
	return m
}

// Explain derives short English reasons and one tip for side A (the web
// client translates them; see fightNote in apps/web/src/lib/fa.ts).
func Explain(a, b Build, o Outcome) (explanations []string, recommendation *string) {
	switch {
	case o.A.PhasesWon > o.B.PhasesWon:
		explanations = append(explanations, fmt.Sprintf("Your cards beat theirs in %d of 3 phases", o.A.PhasesWon))
	case o.B.PhasesWon > o.A.PhasesWon:
		explanations = append(explanations, fmt.Sprintf("Their cards beat yours in %d of 3 phases", o.B.PhasesWon))
	default:
		explanations = append(explanations, "Neither plan out-read the other")
	}
	if o.A.FinisherLanded {
		explanations = append(explanations, "Your finisher landed")
	} else if o.A.FinisherUsed {
		explanations = append(explanations, "Your finisher was parried")
	} else {
		explanations = append(explanations, "Your finisher never fired")
	}
	if o.B.FinisherLanded {
		explanations = append(explanations, "Their finisher landed")
	}
	if o.A.Crits > 0 {
		explanations = append(explanations, fmt.Sprintf("You landed %d critical hits", o.A.Crits))
	}
	if o.B.Crits > 0 {
		explanations = append(explanations, fmt.Sprintf("Opponent landed %d critical hits", o.B.Crits))
	}
	if o.ByJudges {
		explanations = append(explanations, "Nobody went down: the judges decided")
	}

	var rec string
	if o.Result != Win {
		// Point at the first phase the opponent's card won.
		for i := 0; i < 3; i++ {
			if Beats(b.Plan[i], a.Plan[i]) {
				rec = fmt.Sprintf("Phase %d: %s would have beaten their %s", i+1, counterOf(b.Plan[i]), b.Plan[i])
				break
			}
		}
		if rec == "" && !o.A.FinisherUsed {
			rec = "Pick a finisher trigger that fires earlier"
		}
		if rec == "" && b.Speed > a.Speed+3 {
			rec = "They struck first most rounds: a little more speed helps"
		}
	} else if o.HPA < MaxHP(a)/3 {
		rec = "You won but took heavy damage: more guard makes wins safer"
	}
	if rec != "" {
		recommendation = &rec
	}
	return explanations, recommendation
}

// counterOf returns the card that beats c.
func counterOf(c Card) Card {
	for _, x := range Cards {
		if Beats(x, c) {
			return x
		}
	}
	return c
}
