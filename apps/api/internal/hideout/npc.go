package hideout

import (
	"context"

	"github.com/jackc/pgx/v5"
)

// NPCResult is a fight of the active hideout's crew against a computer
// enemy (a street gang). It never touches coins or other players.
type NPCResult struct {
	Won     bool             `json:"won"`
	Chance  float64          `json:"chance"`
	Attack  int              `json:"attackPower"`
	Defense int              `json:"defensePower"`
	Loot    map[string]int64 `json:"loot"`
	Lost    int              `json:"crewLost"`
}

// FightNPC sends the active hideout's fighters against an enemy of the
// given defence. A win brings home loot (after the pawn shop, capped by
// what the crew can carry). Both outcomes cost crew: winLoss% or loseLoss%
// of every fighting job, before lawyers and the clinic. after runs in the
// same transaction, so the caller can record the fight atomically.
func (s *Service) FightNPC(ctx context.Context, userID string, defense int, loot Cost, winLoss, loseLoss int,
	after func(tx pgx.Tx, res *NPCResult) error) (NPCResult, error) {
	now := s.now()
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return NPCResult{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	me, err := s.lockHideoutByUser(ctx, tx, userID, now)
	if err != nil {
		return NPCResult{}, err
	}
	if err := s.syncStock(ctx, tx, me, now); err != nil {
		return NPCResult{}, err
	}
	l := me.levels()
	res := NPCResult{Attack: AttackPower(me.crew, l), Defense: defense, Loot: map[string]int64{}}
	if res.Attack < 1 {
		return NPCResult{}, ErrNoMuscle
	}
	res.Chance = WinChance(res.Attack, res.Defense)
	res.Won = s.roll() < res.Chance
	if res.Won {
		carry := Carry(me.crew, l)
		var total int64
		boosted := Cost{}
		for r, v := range loot {
			boosted[r] = v * int64(100+LootPct(l)) / 100
			total += boosted[r]
		}
		for r, v := range boosted {
			if total > carry && carry > 0 {
				v = v * carry / total
			}
			if v > 0 {
				res.Loot[r] = v
				me.stock[r] += v * Milli
			}
		}
		res.Lost = Losses(&me.crew, l, winLoss)
	} else {
		res.Lost = Losses(&me.crew, l, loseLoss)
	}
	if err := s.persistStock(ctx, tx, me); err != nil {
		return NPCResult{}, err
	}
	if err := persistCrew(ctx, tx, me); err != nil {
		return NPCResult{}, err
	}
	if after != nil {
		if err := after(tx, &res); err != nil {
			return NPCResult{}, err
		}
	}
	return res, tx.Commit(ctx)
}
