// Package fight implements PENGU's deterministic, server-authoritative
// fight engine. Simulate is a pure function: same seed + same inputs
// produce byte-for-byte identical events. No time, no global rand.
package fight

import (
	"crypto/sha256"
	"encoding/binary"
	"fmt"
)

// ConfigVersion is stamped on every fight row; bump when mechanics change.
const ConfigVersion = "v1.0.0"

// Mechanics constants (part of ConfigVersion v1.0.0).
const (
	MaxRounds        = 30
	BaseHP           = 100
	HPPerGuard       = 5
	CritChance       = 0.10  // flat crit probability
	CritTacticsScale = 100.0 // crit multiplier bonus = tactics/CritTacticsScale
	CounterScale     = 0.005 // counter chance per point of tactics (0.5%)
	CounterDamage    = 0.50  // fraction of received damage dealt back
	PrepPowerPerPt   = 0.5   // power per prep point
	PrepPowerMax     = 5.0   // cap on prep power bonus
	EffectPowerBuff  = 10    // first-round buff when an item effect is set
)

// Results from the perspective of combatant A (the PLAYER side).
const (
	Win  = "WIN"
	Loss = "LOSS"
	Draw = "DRAW"
)

// Combatant is a fully-resolved fighter: base stats + equipment bonuses +
// prep bonus already applied by the caller via NewCombatant.
type Combatant struct {
	UserID  string
	Power   int
	Guard   int
	Speed   int
	Tactics int
	// HasEffect is true when any equipped item carries an effect text:
	// grants a one-time +10 power buff on round 1.
	HasEffect bool
}

// Event is one deterministic replay event (contract FightEvent).
type Event struct {
	Seq   int            `json:"seq"`
	Type  string         `json:"type"`  // ATTACK, DEFEND, COUNTER, EFFECT, DAMAGE, HEAL, END
	Actor string         `json:"actor"` // PLAYER, OPPONENT, SYSTEM
	Data  map[string]any `json:"data"`
}

// Outcome is the result of a simulation.
type Outcome struct {
	Result string // WIN/LOSS/DRAW from A's perspective
	Events []Event
	HPA    int
	HPB    int
}

// Seed derives a deterministic int64 seed from the fight id and config
// version, as stored on fights.seed.
func Seed(fightID, configVersion string) int64 {
	sum := sha256.Sum256([]byte("pengu-fight:" + configVersion + ":" + fightID))
	return int64(binary.BigEndian.Uint64(sum[:8]))
}

// mulberry64 PRNG — tiny, fast, fully deterministic across platforms.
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

// PrepPowerBonus converts prep points into bonus power (0.5/pt, max +5).
func PrepPowerBonus(prepPoints int) int {
	bonus := float64(prepPoints) * PrepPowerPerPt
	if bonus > PrepPowerMax {
		bonus = PrepPowerMax
	}
	return int(bonus)
}

// MaxHP computes a combatant's hit points.
func MaxHP(c Combatant) int { return BaseHP + c.Guard*HPPerGuard }

// Simulate runs the deterministic fight between A (PLAYER) and B
// (OPPONENT). prepA/prepB are tonight's prep points for each side.
func Simulate(seed int64, a, b Combatant, prepA, prepB int) Outcome {
	rng := newPRNG(seed)

	powerA := a.Power + PrepPowerBonus(prepA)
	powerB := b.Power + PrepPowerBonus(prepB)
	hpA, hpB := MaxHP(a), MaxHP(b)
	maxA, maxB := hpA, hpB

	events := []Event{}
	seq := 0
	emit := func(typ, actor string, data map[string]any) {
		events = append(events, Event{Seq: seq, Type: typ, Actor: actor, Data: data})
		seq++
	}

	// Round 1 item-effect procs.
	if a.HasEffect {
		powerA += EffectPowerBuff
		emit("EFFECT", "PLAYER", map[string]any{"label": "item effect", "amount": EffectPowerBuff})
	}
	if b.HasEffect {
		powerB += EffectPowerBuff
		emit("EFFECT", "OPPONENT", map[string]any{"label": "item effect", "amount": EffectPowerBuff})
	}

	// Initiative: higher speed acts first every round; ties broken by seed.
	aFirst := a.Speed > b.Speed || (a.Speed == b.Speed && rng.float() < 0.5)

	attack := func(atkPower, atkTactics int, atkActor string, defGuard, defTactics int, hpDef *int, hpAtk *int) {
		// Damage roll: power * (0.85..1.15), flat guard reduction.
		dmg := float64(atkPower) * (0.85 + 0.30*rng.float())
		crit := rng.float() < CritChance
		if crit {
			dmg *= 1 + float64(atkTactics)/CritTacticsScale
		}
		amount := int(dmg) - defGuard
		if amount < 1 {
			amount = 1
		}
		emit("ATTACK", atkActor, map[string]any{"label": "strike"})
		*hpDef -= amount
		if *hpDef < 0 {
			*hpDef = 0
		}
		emit("DAMAGE", atkActor, map[string]any{
			"amount": amount, "crit": crit,
			"playerHp": hpA, "opponentHp": hpB,
			"playerMaxHp": maxA, "opponentMaxHp": maxB,
		})
		// Counter: defender has tactics*0.5% chance to deal 50% back.
		if *hpDef > 0 && rng.float() < float64(defTactics)*CounterScale {
			back := int(float64(amount) * CounterDamage)
			if back < 1 {
				back = 1
			}
			*hpAtk -= back
			if *hpAtk < 0 {
				*hpAtk = 0
			}
			defActor := "PLAYER"
			if atkActor == "PLAYER" {
				defActor = "OPPONENT"
			}
			emit("COUNTER", defActor, map[string]any{
				"amount":   back,
				"playerHp": hpA, "opponentHp": hpB,
				"playerMaxHp": maxA, "opponentMaxHp": maxB,
			})
		}
	}

	for round := 1; round <= MaxRounds && hpA > 0 && hpB > 0; round++ {
		if aFirst {
			attack(powerA, a.Tactics, "PLAYER", b.Guard, b.Tactics, &hpB, &hpA)
			if hpB <= 0 {
				break
			}
			attack(powerB, b.Tactics, "OPPONENT", a.Guard, a.Tactics, &hpA, &hpB)
		} else {
			attack(powerB, b.Tactics, "OPPONENT", a.Guard, a.Tactics, &hpA, &hpB)
			if hpA <= 0 {
				break
			}
			attack(powerA, a.Tactics, "PLAYER", b.Guard, b.Tactics, &hpB, &hpA)
		}
	}

	out := Outcome{Events: events, HPA: hpA, HPB: hpB}
	switch {
	case hpB <= 0 && hpA > 0:
		out.Result = Win
	case hpA <= 0 && hpB > 0:
		out.Result = Loss
	case hpA <= 0 && hpB <= 0:
		out.Result = Draw
	default:
		// Both alive after MaxRounds: higher HP% wins, equal is a draw.
		pctA, pctB := float64(hpA)/float64(maxA), float64(hpB)/float64(maxB)
		switch {
		case pctA > pctB:
			out.Result = Win
		case pctB > pctA:
			out.Result = Loss
		default:
			out.Result = Draw
		}
	}
	emit("END", "SYSTEM", map[string]any{
		"label":    out.Result,
		"playerHp": hpA, "opponentHp": hpB,
		"playerMaxHp": maxA, "opponentMaxHp": maxB,
	})
	out.Events = events
	return out
}

// Explain derives human-readable explanation strings and a recommendation
// for combatant A from the combatants and the event log.
func Explain(a, b Combatant, o Outcome) (explanations []string, recommendation *string) {
	switch {
	case a.Speed > b.Speed:
		explanations = append(explanations, "Your speed advantage granted first strike every round")
	case b.Speed > a.Speed:
		explanations = append(explanations, "Opponent's speed advantage granted them first strike every round")
	default:
		explanations = append(explanations, "Even speed: initiative came down to chance")
	}

	countersByA, countersByB := 0, 0
	critsByA, critsByB := 0, 0
	for _, e := range o.Events {
		switch e.Type {
		case "COUNTER":
			if e.Actor == "PLAYER" {
				countersByA++
			} else {
				countersByB++
			}
		case "DAMAGE":
			if crit, _ := e.Data["crit"].(bool); crit {
				if e.Actor == "PLAYER" {
					critsByA++
				} else {
					critsByB++
				}
			}
		}
	}
	if countersByB >= 3 {
		explanations = append(explanations, "Opponent's counter build punished your attacks")
	}
	if countersByA >= 3 {
		explanations = append(explanations, "Your counter build punished their attacks")
	}
	if critsByA > 0 && o.Result == Win {
		explanations = append(explanations, fmt.Sprintf("You landed %d critical hits", critsByA))
	}
	if critsByB > 0 && o.Result == Loss {
		explanations = append(explanations, fmt.Sprintf("Opponent landed %d critical hits", critsByB))
	}
	if o.Result == Draw {
		explanations = append(explanations, "Neither penguin could break the other within 30 rounds")
	}

	var rec string
	switch o.Result {
	case Loss:
		if a.Guard < b.Power {
			rec = fmt.Sprintf("Raise Guard above %d to survive their burst", b.Power)
		} else {
			rec = fmt.Sprintf("Raise Power above %d to break through their defense", b.Guard+a.Power)
		}
	case Draw:
		rec = "More Power or a crit-focused Tactics build would have broken the stalemate"
	case Win:
		if o.HPA < MaxHP(a)/2 {
			rec = "You won but took heavy damage: more Guard would make wins safer"
		}
	}
	if rec != "" {
		recommendation = &rec
	}
	return explanations, recommendation
}
