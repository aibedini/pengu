package hideout

// Combat math shared by raids, street gangs and the district boss.

func unitOf(job string) Unit {
	for _, u := range Units {
		if u.Job == job {
			return u
		}
	}
	return Unit{}
}

// AttackPct is the attack bonus from research and the gym.
func AttackPct(levels Levels) int { return bonuses(levels).AttackPct + min(levels[Gym], 30) }

// DefensePct is the defence bonus from research, the gym and the bunker.
func DefensePct(levels Levels) int {
	return bonuses(levels).DefensePct + min(levels[Gym], 30) + min(5*levels[Bunker], 50)
}

// AttackPower is the strength of a raid party.
func AttackPower(c Crew, levels Levels) int {
	raw := 0
	for _, u := range Units {
		raw += c.Job(u.Job) * u.Attack
	}
	return raw * (100 + AttackPct(levels)) / 100
}

// DefensePower is the strength of a hideout against raids.
func DefensePower(c Crew, levels Levels) int {
	raw := levels[Headquarters] * DefensePerHQ
	for _, u := range Units {
		raw += c.Job(u.Job) * u.Defense
	}
	return raw * (100 + DefensePct(levels)) / 100
}

// Carry is how many goods a raid party brings home, after the pawn shop.
func Carry(c Crew, levels Levels) int64 {
	var raw int64
	for _, u := range Units {
		raw += int64(c.Job(u.Job) * u.Carry)
	}
	return raw * int64(100+LootPct(levels)) / 100
}

// LootPct is the pawn shop's loot bonus.
func LootPct(levels Levels) int { return min(5*levels[PawnShop], 50) }

// LawyerCutPct is how much lawyers shrink fight losses (3% each, max 60%).
func LawyerCutPct(c Crew) int { return min(3*c.Lawyers, 60) }

// ClinicPct is the share of the lost crew the clinic brings back.
func ClinicPct(levels Levels) int { return min(5*levels[Clinic], 50) }

// SpyPower is the lookouts' strength in spying, with the watchtower and
// the radio room.
func SpyPower(c Crew, levels Levels) int {
	return c.Lookouts + 2*levels[Watchtower] + levels[RadioRoom]
}

// BossPct is the radio room's bonus against the district boss.
func BossPct(levels Levels) int { return min(2*levels[RadioRoom], 40) }

// Losses takes pct% of every fighting job (after lawyers), brings some back
// through the clinic, and returns the crew lost for good.
func Losses(c *Crew, levels Levels, pct int) int {
	pct = pct * (100 - LawyerCutPct(*c)) / 100
	lost := 0
	for _, u := range Units {
		if u.Job == JobLawyers {
			continue
		}
		p := c.ptr(u.Job)
		n := *p * pct / 100
		n -= n * ClinicPct(levels) / 100
		*p -= n
		lost += n
	}
	c.Total -= lost
	return lost
}
