package store

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"

	"pengu/internal/fight"
)

// GetFightBuild returns the player's saved fight build, or the default
// build when they never saved one (saved=false).
func (s *Store) GetFightBuild(ctx context.Context, userID string) (b fight.Build, saved bool, err error) {
	var plan, perks []string
	var finisher string
	err = s.pool.QueryRow(ctx,
		`SELECT power, guard, speed, tactics, plan, finisher, perks FROM fight_builds WHERE user_id = $1`,
		userID,
	).Scan(&b.Power, &b.Guard, &b.Speed, &b.Tactics, &plan, &finisher, &perks)
	if errors.Is(err, pgx.ErrNoRows) {
		return fight.DefaultBuild(userID), false, nil
	}
	if err != nil {
		return fight.Build{}, false, fmt.Errorf("store: get fight build: %w", err)
	}
	b.UserID = userID
	for i := 0; i < len(plan) && i < 3; i++ {
		b.Plan[i] = fight.Card(plan[i])
	}
	b.Finisher = fight.Trigger(finisher)
	b.Perks = make([]fight.Perk, 0, len(perks))
	for _, p := range perks {
		b.Perks = append(b.Perks, fight.Perk(p))
	}
	return b, true, nil
}

// SaveFightBuild stores an already-validated build.
func (s *Store) SaveFightBuild(ctx context.Context, b fight.Build) error {
	plan := []string{string(b.Plan[0]), string(b.Plan[1]), string(b.Plan[2])}
	perks := make([]string, 0, len(b.Perks))
	for _, p := range b.Perks {
		perks = append(perks, string(p))
	}
	_, err := s.pool.Exec(ctx,
		`INSERT INTO fight_builds (user_id, power, guard, speed, tactics, plan, finisher, perks, updated_at)
		 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
		 ON CONFLICT (user_id) DO UPDATE SET power = $2, guard = $3, speed = $4, tactics = $5,
		   plan = $6, finisher = $7, perks = $8, updated_at = now()`,
		b.UserID, b.Power, b.Guard, b.Speed, b.Tactics, plan, string(b.Finisher), perks,
	)
	if err != nil {
		return fmt.Errorf("store: save fight build: %w", err)
	}
	return nil
}

// NightSecret is the commit-reveal secret of one fight night.
type NightSecret struct {
	Night      string
	Secret     string
	SecretHash string
	Revealed   bool
}

// EnsureNightSecret creates the night's secret once (at lock time) and
// returns it. Re-running returns the same secret.
func (s *Store) EnsureNightSecret(ctx context.Context, night string) (NightSecret, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return NightSecret{}, err
	}
	secret := hex.EncodeToString(buf)
	if _, err := s.pool.Exec(ctx,
		`INSERT INTO night_secrets (night, secret, secret_hash) VALUES ($1, $2, $3)
		 ON CONFLICT (night) DO NOTHING`,
		night, secret, fight.SecretHash(secret),
	); err != nil {
		return NightSecret{}, fmt.Errorf("store: ensure night secret: %w", err)
	}
	return s.GetNightSecret(ctx, night)
}

// GetNightSecret reads a night's secret (pgx.ErrNoRows when none).
func (s *Store) GetNightSecret(ctx context.Context, night string) (NightSecret, error) {
	var ns NightSecret
	err := s.pool.QueryRow(ctx,
		`SELECT night::text, secret, secret_hash, revealed_at IS NOT NULL FROM night_secrets WHERE night = $1`,
		night,
	).Scan(&ns.Night, &ns.Secret, &ns.SecretHash, &ns.Revealed)
	if err != nil {
		return NightSecret{}, err
	}
	return ns, nil
}

// RevealNightSecret marks the night's secret public once the night ran.
func (s *Store) RevealNightSecret(ctx context.Context, night string) error {
	_, err := s.pool.Exec(ctx,
		`UPDATE night_secrets SET revealed_at = now() WHERE night = $1 AND revealed_at IS NULL`, night)
	return err
}

// SetFightInputs stores the builds a fight was simulated with.
func (s *Store) SetFightInputs(ctx context.Context, tx pgx.Tx, fightID string, inputs map[string]any) error {
	_, err := tx.Exec(ctx, `UPDATE fights SET inputs = $2 WHERE id = $1`, fightID, inputs)
	return err
}

// FightVerification is what a player needs to re-run a fight.
type FightVerification struct {
	FightID       string
	Night         string
	ConfigVersion string
	Seed          int64
	Inputs        map[string]any
	PlayerA       string
	PlayerB       string
	SecretHash    *string
	Secret        *string // nil until the night is revealed
}

// GetFightVerification loads a fight's verification data for one of its
// participants (pgx.ErrNoRows when the fight is not theirs).
func (s *Store) GetFightVerification(ctx context.Context, fightID, userID string) (FightVerification, error) {
	var v FightVerification
	err := s.pool.QueryRow(ctx, `
		SELECT f.id::text, f.night::text, f.config_version, f.seed, COALESCE(f.inputs, '{}'::jsonb),
		       (SELECT user_id::text FROM fight_players WHERE fight_id = f.id AND side = 'PLAYER'),
		       (SELECT user_id::text FROM fight_players WHERE fight_id = f.id AND side = 'OPPONENT'),
		       ns.secret_hash,
		       CASE WHEN ns.revealed_at IS NOT NULL THEN ns.secret END
		  FROM fights f
		  LEFT JOIN night_secrets ns ON ns.night = f.night
		 WHERE f.id = $1
		   AND EXISTS (SELECT 1 FROM fight_players WHERE fight_id = f.id AND user_id = $2)`,
		fightID, userID,
	).Scan(&v.FightID, &v.Night, &v.ConfigVersion, &v.Seed, &v.Inputs, &v.PlayerA, &v.PlayerB, &v.SecretHash, &v.Secret)
	return v, err
}
