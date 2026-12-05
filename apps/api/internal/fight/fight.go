// Package fight implements PENGU's deterministic, server-authoritative
// fight engine (v1.2). Simulate is a pure function: same seed + same inputs
// produce byte-for-byte identical events. No time, no global rand.
//
// v1.2 includes: an Energy economy, three stances (AGGRESSIVE / BALANCED /
// DEFENSIVE), new moves (QUICK_ATTACK, HEAVY_ATTACK, BLOCK, DODGE,
// COUNTER, SPECIAL), cooldowns, status effects (FREEZE, BLEED, SHIELD,
// RAGE, STUN) and equipment synergy flags on the combatant.
package fight

import (
	"crypto/sha256"
	"encoding/binary"
	"fmt"
)

// ConfigVersion is stamped on every fight row; bump when mechanics change.
const ConfigVersion = "v1.2.0"

// --- mechanics constants (ConfigVersion v1.2.0) ---

const (
	MaxRounds  = 30
	BaseHP     = 100
	HPPerGuard = 5

	// Energy economy.
	MaxEnergy     = 100
	StartEnergy   = 60
	EnergyRegen   = 25
	EnergyQuick   = 10
	EnergyHeavy   = 30
	EnergyDodge   = 15
	EnergyCounter = 15
	EnergySpecial = 50

	// Move power multipliers (against base power).
	QuickMultiplier   = 0.7
	HeavyMultiplier   = 1.5
	SpecialMultiplier = 2.2
	BlockReduction    = 0.60
	DodgeChance       = 0.50

	// Crit.
	CritChance       = 0.10
	CritTacticsScale = 100.0

	// Reactive defenses. Tactics improves both counter and block-parry odds.
	CounterBaseChance      = 0.25
	CounterTacticsScale    = 0.01
	CounterMaxChance       = 0.60
	CounterDamage          = 0.50
	BlockParryBaseChance   = 0.15
	BlockParryTacticsScale = 0.005
	BlockParryMaxChance    = 0.35
	BlockParryDamage       = 0.25

	// Prep.
	PrepPowerPerPt = 0.5
	PrepPowerMax   = 5.0

	// Effect buff.
	EffectPowerBuff = 10

	// Cooldowns (rounds).
	SpecialCooldown = 5
	EffectCooldown  = 4

	// Status effect durations (rounds).
	FreezeDuration = 2
	BleedDuration  = 3
	BleedPerTick   = 0.05 // 5% of max HP per round
	ShieldAbsorb   = 8
	RageThreshold  = 0.30 // below 30% HP
	RagePowerBonus = 0.30 // +30% power

	// Anti-stall pressure. It starts after the normal fight-length p95 and
	// ramps in three bounded steps, leaving early fights unchanged.
	FatigueStartRound    = 21
	FatigueStepRounds    = 3
	FatigueDamagePerStep = 0.10
	FatigueMaxBonus      = 0.30

	FrozenBulwarkHeal = 5
)

// Stance is a combatant's tactical disposition.
type Stance string

const (
	StanceAggressive Stance = "AGGRESSIVE"
	StanceBalanced   Stance = "BALANCED"
	StanceDefensive  Stance = "DEFENSIVE"
)

// Move is one tactical action.
type Move string

const (
	MoveQuickAttack Move = "QUICK_ATTACK"
	MoveHeavyAttack Move = "HEAVY_ATTACK"
	MoveBlock       Move = "BLOCK"
	MoveDodge       Move = "DODGE"
	MoveCounter     Move = "COUNTER"
	MoveSpecial     Move = "SPECIAL"
	MoveIdle        Move = "IDLE" // stunned / waiting
)

// Status effects (event types mirror these).
const (
	EffectFreeze = "FREEZE"
	EffectBleed  = "BLEED"
	EffectShield = "SHIELD"
	EffectRage   = "RAGE"
	EffectStun   = "STUN"
)

// Mechanic is a stable, engine-facing item behavior. Catalog presentation
// text and localized item names must never select fight mechanics.
type Mechanic string

const (
	MechanicReflectFirstCounter      Mechanic = "REFLECT_FIRST_COUNTER"
	MechanicFirstEffectImmunity      Mechanic = "FIRST_EFFECT_IMMUNITY"
	MechanicInitiativeBonus          Mechanic = "INITIATIVE_BONUS"
	MechanicFirstAttackUncounterable Mechanic = "FIRST_ATTACK_UNCOUNTERABLE"
	MechanicBlockHeal                Mechanic = "BLOCK_HEAL"
	MechanicPowerBuff                Mechanic = "POWER_BUFF"
	MechanicBleedOnHit               Mechanic = "BLEED_ON_HIT"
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
	// Stance is picked by the caller (or chosen from the build when empty).
	Stance Stance
	// Mechanics are resolved from stable catalog item codes by the caller.
	Mechanics []Mechanic
	// Synergy marks an equipment set bonus (e.g. Ice Helmet + Frost Gadget).
	Synergy string // e.g. "FROST" when both pieces are present
}

// Event is one deterministic replay event (contract FightEvent).
type Event struct {
	Seq   int            `json:"seq"`
	Type  string         `json:"type"`  // ATTACK, HEAVY_ATTACK, ... , EFFECT, DAMAGE, HEAL, END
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

// intn returns a value in [0, n).
func (r *prng) intn(n int) int {
	if n <= 0 {
		return 0
	}
	return int(r.next() % uint64(n))
}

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

// StanceForBuild picks a stance from the combatant's stat profile when none
// was set. Pure function (deterministic).
func StanceForBuild(c Combatant) Stance {
	if c.Stance != "" {
		return c.Stance
	}
	switch {
	case c.Power >= c.Guard+4 && c.Speed <= c.Tactics:
		return StanceAggressive
	case c.Guard > c.Power && c.Speed <= c.Power:
		return StanceDefensive
	default:
		return StanceBalanced
	}
}

// StanceForTactic lets a stable tactic item code override the automatic build
// stance. Unknown or empty codes deliberately fall back to the stat build.
func StanceForTactic(tacticCode string, c Combatant) Stance {
	switch tacticCode {
	case "FROZEN_BULWARK_V1":
		return StanceDefensive
	case "SLIPSTREAM_FEINT_V1", "PECK_ORDER_V1":
		return StanceAggressive
	default:
		return StanceForBuild(c)
	}
}

// SynergyForEquipment resolves set bonuses from stable catalog item codes.
func SynergyForEquipment(itemCodes []string) string {
	hasFrostHelm, hasIceLantern := false, false
	for _, code := range itemCodes {
		switch code {
		case "FROST_HELM_V1":
			hasFrostHelm = true
		case "ICE_LANTERN_V1":
			hasIceLantern = true
		}
	}
	if hasFrostHelm && hasIceLantern {
		return "FROST"
	}
	return ""
}

// MechanicsForEquipment maps immutable catalog codes to implemented combat
// behavior. Descriptive item text remains presentation-only.
func MechanicsForEquipment(itemCodes []string) []Mechanic {
	mechanics := make([]Mechanic, 0, len(itemCodes))
	for _, code := range itemCodes {
		switch code {
		case "BLIZZARD_CROWN_V1":
			mechanics = append(mechanics, MechanicReflectFirstCounter)
		case "EMPEROR_S_SHROUD_V1":
			mechanics = append(mechanics, MechanicFirstEffectImmunity)
		case "SNOWGLOBE_OF_WHISPERS_V1":
			mechanics = append(mechanics, MechanicInitiativeBonus)
		case "SLIPSTREAM_FEINT_V1":
			mechanics = append(mechanics, MechanicFirstAttackUncounterable)
		case "FROZEN_BULWARK_V1":
			mechanics = append(mechanics, MechanicBlockHeal)
		}
	}
	return mechanics
}

// Simulate runs the deterministic v1.2 fight between A (PLAYER) and B
// (OPPONENT). See the engine section below.

// --- engine v1.2 ---

type fighter struct {
	userID    string
	name      string // PLAYER / OPPONENT
	power     int
	guard     int
	speed     int
	tactics   int
	stance    Stance
	hp        int
	maxHP     int
	energy    int
	synergy   string
	mechanics map[Mechanic]bool

	specialCD int
	effectCD  int
	synergyCD int

	freeze int
	bleed  int
	shield int
	rage   bool
	stun   int

	reflectedCounterAvailable    bool
	effectImmunityAvailable      bool
	uncounterableAttackAvailable bool
}

func newFighter(c Combatant, name string, prep int) *fighter {
	power := c.Power + PrepPowerBonus(prep)
	mechanics := make(map[Mechanic]bool, len(c.Mechanics))
	for _, mechanic := range c.Mechanics {
		mechanics[mechanic] = true
	}
	if mechanics[MechanicPowerBuff] {
		power += EffectPowerBuff
	}
	f := &fighter{
		userID: c.UserID, name: name,
		power: power, guard: c.Guard, speed: c.Speed, tactics: c.Tactics,
		stance: StanceForBuild(c),
		hp:     MaxHP(c), maxHP: MaxHP(c), energy: StartEnergy,
		synergy: c.Synergy, mechanics: mechanics,
	}
	f.reflectedCounterAvailable = mechanics[MechanicReflectFirstCounter]
	f.effectImmunityAvailable = mechanics[MechanicFirstEffectImmunity]
	f.uncounterableAttackAvailable = mechanics[MechanicFirstAttackUncounterable]
	return f
}

func (f *fighter) effectiveSpeed() int {
	speed := f.speed
	if f.freeze > 0 {
		speed /= 2
	}
	if f.mechanics[MechanicInitiativeBonus] {
		speed++
	}
	return speed
}

func (f *fighter) effectivePower() int {
	if f.rage {
		return int(float64(f.power) * (1 + RagePowerBonus))
	}
	return f.power
}

func (f *fighter) tick() {
	if f.freeze > 0 {
		f.freeze--
	}
	if f.bleed > 0 {
		f.bleed--
	}
	if f.stun > 0 {
		f.stun--
	}
	if f.specialCD > 0 {
		f.specialCD--
	}
	if f.effectCD > 0 {
		f.effectCD--
	}
	if f.synergyCD > 0 {
		f.synergyCD--
	}
	f.energy += EnergyRegen
	if f.energy > MaxEnergy {
		f.energy = MaxEnergy
	}
}

func moveCost(m Move) int {
	switch m {
	case MoveQuickAttack:
		return EnergyQuick
	case MoveHeavyAttack:
		return EnergyHeavy
	case MoveDodge:
		return EnergyDodge
	case MoveCounter:
		return EnergyCounter
	case MoveSpecial:
		return EnergySpecial
	default:
		return 0
	}
}

func (f *fighter) spendMove(m Move) {
	f.energy -= moveCost(m)
	if f.energy < 0 {
		// chooseMove only returns affordable moves; keep this invariant local
		// so future move-selection changes cannot create negative energy.
		f.energy = 0
	}
}

func counterChance(tactics int) float64 {
	chance := CounterBaseChance + float64(tactics)*CounterTacticsScale
	if chance > CounterMaxChance {
		return CounterMaxChance
	}
	return chance
}

func blockParryChance(tactics int) float64 {
	chance := BlockParryBaseChance + float64(tactics)*BlockParryTacticsScale
	if chance > BlockParryMaxChance {
		return BlockParryMaxChance
	}
	return chance
}

// chooseMove picks a move based on stance, energy, HP, and cooldowns.
func (f *fighter) chooseMove(rng *prng, opponent *fighter, round int) Move {
	if f.stun > 0 {
		return MoveIdle
	}
	lowHP := f.hp < int(float64(f.maxHP)*RageThreshold)
	if f.specialCD == 0 && f.energy >= EnergySpecial && round > 1 && (lowHP || f.energy >= 80 || rng.float() < 0.15) {
		return MoveSpecial
	}
	switch f.stance {
	case StanceAggressive:
		if f.energy >= EnergyHeavy {
			if rng.float() < 0.55 {
				return MoveHeavyAttack
			}
			if f.energy >= EnergyCounter && rng.float() < 0.25 {
				return MoveCounter
			}
			return MoveQuickAttack
		}
		if f.energy >= EnergyCounter && rng.float() < 0.5 {
			return MoveCounter
		}
		return MoveQuickAttack
	case StanceDefensive:
		// Defensive fighters still apply pressure; they reserve roughly one
		// third of actions for reactive defense instead of stalling forever.
		roll := rng.float()
		if lowHP {
			switch {
			case roll < 0.10 && f.energy >= EnergyHeavy:
				return MoveHeavyAttack
			case roll < 0.40:
				return MoveQuickAttack
			case roll < 0.65 && f.energy >= EnergyCounter:
				return MoveCounter
			case roll < 0.78 && f.energy >= EnergyDodge:
				return MoveDodge
			default:
				return MoveBlock
			}
		}
		switch {
		case roll < 0.20 && f.energy >= EnergyHeavy:
			return MoveHeavyAttack
		case roll < 0.60:
			return MoveQuickAttack
		case roll < 0.78 && f.energy >= EnergyCounter:
			return MoveCounter
		case roll < 0.88 && f.energy >= EnergyDodge:
			return MoveDodge
		default:
			return MoveBlock
		}
	default: // BALANCED
		if f.energy >= EnergyHeavy && rng.float() < 0.4 {
			return MoveHeavyAttack
		}
		if f.energy >= EnergyCounter && rng.float() < 0.3 {
			return MoveCounter
		}
		if f.energy >= EnergyDodge && lowHP && rng.float() < 0.4 {
			return MoveDodge
		}
		if rng.float() < 0.6 {
			return MoveQuickAttack
		}
		if f.energy >= EnergyDodge {
			return MoveDodge
		}
		return MoveBlock
	}
}

func (f *fighter) applyDamage(amount int) int {
	remaining := amount
	if f.shield > 0 {
		absorb := f.shield
		if absorb > remaining {
			absorb = remaining
		}
		f.shield -= absorb
		remaining -= absorb
	}
	f.hp -= remaining
	if f.hp < 0 {
		f.hp = 0
	}
	return remaining
}

func (f *fighter) heal(amount int) int {
	before := f.hp
	f.hp = min(f.hp+amount, f.maxHP)
	return f.hp - before
}

func fatigueBonus(round int) float64 {
	if round < FatigueStartRound {
		return 0
	}
	steps := 1 + (round-FatigueStartRound)/FatigueStepRounds
	bonus := float64(steps) * FatigueDamagePerStep
	if bonus > FatigueMaxBonus {
		return FatigueMaxBonus
	}
	return bonus
}

// Simulate runs the deterministic v1.2 fight between A (PLAYER) and B
// (OPPONENT). prepA/prepB are tonight's prep points for each side.
func Simulate(seed int64, a, b Combatant, prepA, prepB int) Outcome {
	rng := newPRNG(seed)
	fa := newFighter(a, "PLAYER", prepA)
	fb := newFighter(b, "OPPONENT", prepB)

	events := []Event{}
	seq := 0
	emit := func(typ, actor string, data map[string]any) {
		events = append(events, Event{Seq: seq, Type: typ, Actor: actor, Data: data})
		seq++
	}
	hpSnapshot := func() map[string]any {
		return map[string]any{
			"playerHp": fa.hp, "opponentHp": fb.hp,
			"playerMaxHp": fa.maxHP, "opponentMaxHp": fb.maxHP,
			"playerEnergy": fa.energy, "opponentEnergy": fb.energy,
		}
	}

	// Round 1 procs + stances.
	if fa.mechanics[MechanicPowerBuff] {
		emit("EFFECT", "PLAYER", map[string]any{"label": "item effect", "amount": EffectPowerBuff, "round": 1})
	}
	if fb.mechanics[MechanicPowerBuff] {
		emit("EFFECT", "OPPONENT", map[string]any{"label": "item effect", "amount": EffectPowerBuff, "round": 1})
	}
	if fa.mechanics[MechanicInitiativeBonus] {
		emit("EFFECT", "PLAYER", map[string]any{"label": "initiative +1", "amount": 1, "round": 1})
	}
	if fb.mechanics[MechanicInitiativeBonus] {
		emit("EFFECT", "OPPONENT", map[string]any{"label": "initiative +1", "amount": 1, "round": 1})
	}
	if fa.synergy != "" {
		emit("EFFECT", "PLAYER", map[string]any{"label": "synergy " + fa.synergy, "round": 1})
	}
	if fb.synergy != "" {
		emit("EFFECT", "OPPONENT", map[string]any{"label": "synergy " + fb.synergy, "round": 1})
	}
	emit("EFFECT", "PLAYER", map[string]any{"label": "stance " + string(fa.stance), "round": 1})
	emit("EFFECT", "OPPONENT", map[string]any{"label": "stance " + string(fb.stance), "round": 1})
	emit("ROUND", "SYSTEM", map[string]any{"label": "fight start", "round": 1})

	for round := 1; round <= MaxRounds && fa.hp > 0 && fb.hp > 0; round++ {
		if round > 1 {
			emit("ROUND", "SYSTEM", map[string]any{"label": "round " + fmt.Sprint(round), "round": round})
		}
		currentFatigue := fatigueBonus(round)
		if currentFatigue > fatigueBonus(round-1) {
			emit("FATIGUE", "SYSTEM", map[string]any{
				"label":  "fatigue +" + fmt.Sprint(int(currentFatigue*100)) + "% damage",
				"amount": int(currentFatigue * 100), "round": round,
			})
		}

		// Rage when below threshold (once per fighter).
		for _, f := range []*fighter{fa, fb} {
			if !f.rage && f.hp < int(float64(f.maxHP)*RageThreshold) {
				f.rage = true
				emit("RAGE", f.name, map[string]any{"label": "rage +30% power", "round": round})
			}
		}

		// Bleed DoT.
		for _, f := range []*fighter{fa, fb} {
			if f.bleed > 0 {
				tick := int(float64(f.maxHP) * BleedPerTick)
				if tick < 1 {
					tick = 1
				}
				f.hp -= tick
				if f.hp < 0 {
					f.hp = 0
				}
				other := fb
				if f == fb {
					other = fa
				}
				emit("BLEED", other.name, map[string]any{"label": "bleed " + fmt.Sprint(tick), "amount": tick, "round": round})
			}
		}
		if fa.hp <= 0 || fb.hp <= 0 {
			break
		}

		mA := fa.chooseMove(rng, fb, round)
		mB := fb.chooseMove(rng, fa, round)
		fa.spendMove(mA)
		fb.spendMove(mB)
		aFirst := fa.effectiveSpeed() > fb.effectiveSpeed() ||
			(fa.effectiveSpeed() == fb.effectiveSpeed() && rng.float() < 0.5)

		var first, second *fighter
		var mFirst, mSecond Move
		if aFirst {
			first, second, mFirst, mSecond = fa, fb, mA, mB
		} else {
			first, second, mFirst, mSecond = fb, fa, mB, mA
		}

		emitMove := func(f *fighter, m Move) {
			if m == MoveIdle {
				emit("STUN", f.name, map[string]any{"label": "stunned", "round": round})
				return
			}
			emit(string(m), f.name, map[string]any{"label": string(m), "round": round, "energyCost": moveCost(m)})
		}
		emitMove(first, mFirst)
		emitMove(second, mSecond)

		resolve := func(attacker, defender *fighter, am, dm Move, round int) {
			if attacker.hp <= 0 || defender.hp <= 0 {
				return
			}
			if am != MoveQuickAttack && am != MoveHeavyAttack && am != MoveSpecial {
				return
			}
			uncounterable := attacker.uncounterableAttackAvailable
			if uncounterable {
				attacker.uncounterableAttackAvailable = false
			}

			multiplier := QuickMultiplier
			switch am {
			case MoveHeavyAttack:
				multiplier = HeavyMultiplier
			case MoveSpecial:
				multiplier = SpecialMultiplier
				attacker.specialCD = SpecialCooldown
			}
			dmg := int(float64(attacker.effectivePower()) * multiplier * (0.85 + 0.30*rng.float()))
			crit := rng.float() < CritChance
			if crit {
				dmg = int(float64(dmg) * (1 + float64(attacker.tactics)/CritTacticsScale))
			}
			dmg = int(float64(dmg) * (1 + fatigueBonus(round)))

			grantShield := false
			switch dm {
			case MoveBlock:
				rawDamage := dmg
				dmg = max(int(float64(dmg)*(1-BlockReduction)), 1)
				grantShield = true
				emit("BLOCK", defender.name, map[string]any{
					"label": "blocked", "amount": rawDamage - dmg, "round": round,
				})
				if rng.float() < blockParryChance(defender.tactics) {
					back := max(int(float64(rawDamage)*BlockParryDamage), 1)
					net := attacker.applyDamage(back)
					emit("COUNTER", defender.name, map[string]any{
						"label": "block parry", "amount": net, "round": round,
					})
					data := hpSnapshot()
					data["amount"] = net
					data["crit"] = false
					data["round"] = round
					emit("DAMAGE", defender.name, data)
				}
			case MoveDodge:
				if rng.float() < DodgeChance {
					emit("DODGE", defender.name, map[string]any{"label": "dodged", "round": round})
					return
				}
			case MoveCounter:
				if uncounterable {
					emit("EFFECT", attacker.name, map[string]any{
						"label": "first attack cannot be countered", "round": round,
					})
					break
				}
				if rng.float() < counterChance(defender.tactics) {
					back := max(int(float64(dmg)*CounterDamage), 1)
					if attacker.reflectedCounterAvailable {
						attacker.reflectedCounterAvailable = false
						net := defender.applyDamage(back)
						emit("COUNTER", attacker.name, map[string]any{
							"label": "reflected counter", "amount": net, "round": round,
						})
						data := hpSnapshot()
						data["amount"] = net
						data["crit"] = false
						data["round"] = round
						emit("DAMAGE", attacker.name, data)
						return
					}
					net := attacker.applyDamage(back)
					emit("COUNTER", defender.name, map[string]any{
						"label": "counter", "amount": net, "round": round,
					})
					data := hpSnapshot()
					data["amount"] = net
					data["crit"] = false
					data["round"] = round
					emit("DAMAGE", defender.name, data)
					return
				}
			}

			dmg = max(dmg-defender.guard, 1)
			if am != MoveSpecial {
				emit("ATTACK", attacker.name, map[string]any{
					"label": "strike", "round": round, "energyCost": moveCost(am),
				})
			}
			net := defender.applyDamage(dmg)
			data := hpSnapshot()
			data["amount"] = net
			data["crit"] = crit
			data["round"] = round
			emit("DAMAGE", attacker.name, data)

			if grantShield && defender.hp > 0 {
				defender.shield = ShieldAbsorb
				emit("SHIELD", defender.name, map[string]any{
					"label": "guard shield", "amount": ShieldAbsorb, "round": round,
				})
				if defender.mechanics[MechanicBlockHeal] {
					healed := defender.heal(FrozenBulwarkHeal)
					if healed > 0 {
						data := hpSnapshot()
						data["label"] = "frozen bulwark heal"
						data["amount"] = healed
						data["round"] = round
						emit("HEAL", defender.name, data)
					}
				}
			}
			applyStatus := func(target *fighter, status string) bool {
				if !target.effectImmunityAvailable {
					return true
				}
				target.effectImmunityAvailable = false
				emit("EFFECT", target.name, map[string]any{
					"label": "blocked first effect", "effect": status, "round": round,
				})
				return false
			}
			if defender.hp > 0 && attacker.synergy == "FROST" && attacker.synergyCD == 0 {
				attacker.synergyCD = EffectCooldown
				if applyStatus(defender, EffectFreeze) {
					defender.freeze = FreezeDuration
					emit("FREEZE", attacker.name, map[string]any{"label": "froze opponent", "round": round})
				}
			}
			if defender.hp > 0 && attacker.effectCD == 0 && attacker.mechanics[MechanicBleedOnHit] && rng.float() < 0.2 {
				attacker.effectCD = EffectCooldown
				if applyStatus(defender, EffectBleed) {
					defender.bleed = BleedDuration
					emit("BLEED", attacker.name, map[string]any{"label": "applied bleed", "round": round})
				}
			}
			if am == MoveSpecial && defender.hp > 0 && rng.float() < 0.2 {
				if applyStatus(defender, EffectStun) {
					defender.stun = 1
					emit("STUN", attacker.name, map[string]any{"label": "stunned opponent", "round": round})
				}
			}
		}

		resolve(first, second, mFirst, mSecond, round)
		if second.hp <= 0 {
			break
		}
		resolve(second, first, mSecond, mFirst, round)

		fa.tick()
		fb.tick()
	}

	out := Outcome{Events: events, HPA: fa.hp, HPB: fb.hp}
	switch {
	case fb.hp <= 0 && fa.hp > 0:
		out.Result = Win
	case fa.hp <= 0 && fb.hp > 0:
		out.Result = Loss
	case fa.hp <= 0 && fb.hp <= 0:
		out.Result = Draw
	default:
		pctA, pctB := float64(fa.hp)/float64(fa.maxHP), float64(fb.hp)/float64(fb.maxHP)
		switch {
		case pctA > pctB:
			out.Result = Win
		case pctB > pctA:
			out.Result = Loss
		default:
			out.Result = Draw
		}
	}
	data := hpSnapshot()
	data["label"] = out.Result
	emit("END", "SYSTEM", data)
	out.Events = events
	return out
}

// Explain derives human-readable explanation strings and a recommendation
// for combatant A from the combatants and the event log.
func Explain(a, b Combatant, o Outcome) (explanations []string, recommendation *string) {
	firstByRound := map[int]string{}
	for _, event := range o.Events {
		round, ok := event.Data["round"].(int)
		if !ok || firstByRound[round] != "" || !isPrimaryMoveEvent(event.Type) {
			continue
		}
		firstByRound[round] = event.Actor
	}
	firstA, firstB := 0, 0
	for _, actor := range firstByRound {
		if actor == "PLAYER" {
			firstA++
		} else if actor == "OPPONENT" {
			firstB++
		}
	}
	initiativeRounds := firstA + firstB
	switch {
	case firstA > firstB:
		explanations = append(explanations, fmt.Sprintf("You acted first in %d of %d rounds", firstA, initiativeRounds))
	case firstB > firstA:
		explanations = append(explanations, fmt.Sprintf("Opponent acted first in %d of %d rounds", firstB, initiativeRounds))
	case initiativeRounds > 0:
		explanations = append(explanations, fmt.Sprintf("Initiative was even across %d rounds", initiativeRounds))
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
		explanations = append(explanations, fmt.Sprintf("Neither penguin could break the other within %d rounds", MaxRounds))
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

func isPrimaryMoveEvent(eventType string) bool {
	switch eventType {
	case string(MoveQuickAttack), string(MoveHeavyAttack), string(MoveBlock),
		string(MoveDodge), string(MoveCounter), string(MoveSpecial), EffectStun:
		return true
	default:
		return false
	}
}
