package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// RivalryCooldown: one revenge rematch per pair of fighters in this window.
const RivalryCooldown = 14 * 24 * time.Hour

// Rivalry errors.
var (
	ErrRivalryNotAllowed = errors.New("store: revenge is only for a night fight you lost")
	ErrRivalryTooSoon    = errors.New("store: you already had a revenge with this fighter in the last 14 nights")
)

// Rivalry is a revenge request.
type Rivalry struct {
	ID             string    `json:"id"`
	ChallengerID   string    `json:"-"`
	TargetID       string    `json:"-"`
	ChallengerName string    `json:"challenger"`
	TargetName     string    `json:"target"`
	FightID        string    `json:"fightId"`
	Status         string    `json:"status"`
	Night          *string   `json:"night"`
	CreatedAt      time.Time `json:"createdAt"`
	Incoming       bool      `json:"incoming"`
}

// CreateRivalry files a revenge request from the loser of a settled night
// fight against its winner.
func (s *Store) CreateRivalry(ctx context.Context, challengerID, fightID string) (Rivalry, error) {
	var targetID, result string
	err := s.pool.QueryRow(ctx, `
		SELECT op.user_id::text, me.result FROM fight_players me
		  JOIN fight_players op ON op.fight_id = me.fight_id AND op.user_id <> me.user_id
		  JOIN fights f ON f.id = me.fight_id
		 WHERE me.fight_id = $1 AND me.user_id = $2 AND f.settled_at IS NOT NULL`, fightID, challengerID).Scan(&targetID, &result)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && result != "LOSS") {
		return Rivalry{}, ErrRivalryNotAllowed
	}
	if err != nil {
		return Rivalry{}, fmt.Errorf("store: rivalry fight: %w", err)
	}
	var recent bool
	if err := s.pool.QueryRow(ctx, `
		SELECT EXISTS (SELECT 1 FROM rivalries
		 WHERE ((challenger_id = $1 AND target_id = $2) OR (challenger_id = $2 AND target_id = $1))
		   AND status IN ('PENDING', 'ACCEPTED', 'USED') AND created_at > now() - $3::interval)`,
		challengerID, targetID, fmt.Sprintf("%d hours", int(RivalryCooldown.Hours()))).Scan(&recent); err != nil {
		return Rivalry{}, err
	}
	if recent {
		return Rivalry{}, ErrRivalryTooSoon
	}
	var id string
	err = s.pool.QueryRow(ctx, `
		INSERT INTO rivalries (challenger_id, target_id, fight_id) VALUES ($1, $2, $3)
		ON CONFLICT (fight_id) DO UPDATE SET fight_id = rivalries.fight_id RETURNING id::text`,
		challengerID, targetID, fightID).Scan(&id)
	if err != nil {
		return Rivalry{}, fmt.Errorf("store: create rivalry: %w", err)
	}
	return s.getRivalry(ctx, id, challengerID)
}

// RespondRivalry lets the target accept or decline a pending request.
func (s *Store) RespondRivalry(ctx context.Context, id, targetID string, accept bool) (Rivalry, error) {
	status := "DECLINED"
	if accept {
		status = "ACCEPTED"
	}
	tag, err := s.pool.Exec(ctx,
		`UPDATE rivalries SET status = $3 WHERE id = $1 AND target_id = $2 AND status = 'PENDING'`, id, targetID, status)
	if err != nil {
		return Rivalry{}, fmt.Errorf("store: respond rivalry: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return Rivalry{}, pgx.ErrNoRows
	}
	return s.getRivalry(ctx, id, targetID)
}

const rivalryCols = `r.id::text, r.challenger_id::text, r.target_id::text, uc.username::text, ut.username::text,
	r.fight_id::text, r.status, r.night::text, r.created_at`

func scanRivalry(row pgx.Row, viewer string) (Rivalry, error) {
	var r Rivalry
	err := row.Scan(&r.ID, &r.ChallengerID, &r.TargetID, &r.ChallengerName, &r.TargetName, &r.FightID, &r.Status, &r.Night, &r.CreatedAt)
	r.Incoming = r.TargetID == viewer
	return r, err
}

func (s *Store) getRivalry(ctx context.Context, id, viewer string) (Rivalry, error) {
	return scanRivalry(s.pool.QueryRow(ctx, `SELECT `+rivalryCols+` FROM rivalries r
		JOIN users uc ON uc.id = r.challenger_id JOIN users ut ON ut.id = r.target_id WHERE r.id = $1`, id), viewer)
}

// ListRivalries returns the user's revenge requests of the last 14 days.
func (s *Store) ListRivalries(ctx context.Context, userID string) ([]Rivalry, error) {
	rows, err := s.pool.Query(ctx, `SELECT `+rivalryCols+` FROM rivalries r
		JOIN users uc ON uc.id = r.challenger_id JOIN users ut ON ut.id = r.target_id
		WHERE (r.challenger_id = $1 OR r.target_id = $1) AND r.created_at > now() - interval '14 days'
		ORDER BY r.created_at DESC LIMIT 20`, userID)
	if err != nil {
		return nil, fmt.Errorf("store: rivalries: %w", err)
	}
	defer rows.Close()
	out := []Rivalry{}
	for rows.Next() {
		r, err := scanRivalry(rows, userID)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// AcceptedRivalries lists accepted rematches waiting for a night, oldest
// first.
func (s *Store) AcceptedRivalries(ctx context.Context) ([]Rivalry, error) {
	rows, err := s.pool.Query(ctx, `SELECT `+rivalryCols+` FROM rivalries r
		JOIN users uc ON uc.id = r.challenger_id JOIN users ut ON ut.id = r.target_id
		WHERE r.status = 'ACCEPTED' ORDER BY r.created_at`)
	if err != nil {
		return nil, fmt.Errorf("store: accepted rivalries: %w", err)
	}
	defer rows.Close()
	out := []Rivalry{}
	for rows.Next() {
		r, err := scanRivalry(rows, "")
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// MarkRivalryUsed records the night a rematch was paired.
func (s *Store) MarkRivalryUsed(ctx context.Context, id, night string) error {
	_, err := s.pool.Exec(ctx, `UPDATE rivalries SET status = 'USED', night = $2 WHERE id = $1 AND status = 'ACCEPTED'`, id, night)
	return err
}
