package store

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// --- Night runs ---

// NightRun tracks the processing state of one fight night.
type NightRun struct {
	Night       string // YYYY-MM-DD (fight date)
	LockedAt    *time.Time
	StartedAt   *time.Time
	CompletedAt *time.Time
	Stats       map[string]any
	// BuildsFrozenAt is set once the build lock froze tonight's builds.
	BuildsFrozenAt *time.Time
}

// GetNightRun fetches the run row for a night (pgx.ErrNoRows when absent).
func (s *Store) GetNightRun(ctx context.Context, night string) (NightRun, error) {
	var r NightRun
	err := s.pool.QueryRow(ctx,
		`SELECT night::text, locked_at, started_at, completed_at, stats, builds_frozen_at FROM night_runs WHERE night = $1`,
		night,
	).Scan(&r.Night, &r.LockedAt, &r.StartedAt, &r.CompletedAt, &r.Stats, &r.BuildsFrozenAt)
	if err != nil {
		return NightRun{}, err
	}
	return r, nil
}

// MarkNightLocked records that the lock phase ran for a night.
func (s *Store) MarkNightLocked(ctx context.Context, night string) error {
	_, err := s.pool.Exec(ctx,
		`INSERT INTO night_runs (night, locked_at) VALUES ($1, now())
		 ON CONFLICT (night) DO UPDATE SET locked_at = COALESCE(night_runs.locked_at, now())`,
		night,
	)
	if err != nil {
		return fmt.Errorf("store: mark night locked: %w", err)
	}
	return nil
}

// StartNightRun marks the night as in-progress (FIGHTING phase).
func (s *Store) StartNightRun(ctx context.Context, night string) error {
	_, err := s.pool.Exec(ctx,
		`INSERT INTO night_runs (night, started_at) VALUES ($1, now())
		 ON CONFLICT (night) DO UPDATE SET started_at = COALESCE(night_runs.started_at, now())`,
		night,
	)
	if err != nil {
		return fmt.Errorf("store: start night run: %w", err)
	}
	return nil
}

// CompleteNightRun marks the night done with batch stats.
func (s *Store) CompleteNightRun(ctx context.Context, night string, stats map[string]any) error {
	_, err := s.pool.Exec(ctx,
		`UPDATE night_runs SET completed_at = now(), stats = $2 WHERE night = $1`,
		night, stats,
	)
	if err != nil {
		return fmt.Errorf("store: complete night run: %w", err)
	}
	return nil
}

// --- Lock phase ---

// ActivePlayer lists ACTIVE players with stats for the lock phase.
func (s *Store) ListActivePlayerIDs(ctx context.Context) ([]string, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT a.user_id FROM admissions a
		 JOIN player_stats ps ON ps.user_id = a.user_id
		 WHERE a.status = $1
		   AND NOT EXISTS (SELECT 1 FROM player_sanctions ps WHERE ps.user_id = a.user_id AND ps.kind = 'BAN'
		                   AND ps.lifted_at IS NULL AND (ps.until IS NULL OR ps.until > now()))
		   -- Players on vacation sit the night out.
		   AND NOT EXISTS (SELECT 1 FROM player_vacations v WHERE v.user_id = a.user_id
		                   AND v.ended_at IS NULL AND v.starts_at <= now() AND v.ends_at > now())
		 ORDER BY a.user_id`,
		AdmissionActive,
	)
	if err != nil {
		return nil, fmt.Errorf("store: list active players: %w", err)
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

// InsertLoadoutLock records the daily loadout lock, inside the caller's
// transaction. The row is per user; re-locking on a new night moves the
// lock date forward (idempotent within one night).
func (s *Store) InsertLoadoutLock(ctx context.Context, tx pgx.Tx, userID, night string) error {
	if _, err := tx.Exec(ctx,
		`INSERT INTO loadout_locks (user_id, locked_for) VALUES ($1, $2)
		 ON CONFLICT (user_id) DO UPDATE SET locked_for = $2`,
		userID, night,
	); err != nil {
		return fmt.Errorf("store: insert loadout lock: %w", err)
	}
	return nil
}

// LockedPlayerIDs returns users locked for the given night.
func (s *Store) LockedPlayerIDs(ctx context.Context, night string) ([]string, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT user_id FROM loadout_locks WHERE locked_for = $1 ORDER BY user_id`,
		night,
	)
	if err != nil {
		return nil, fmt.Errorf("store: locked players: %w", err)
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

// PlayersWithFightTonight returns user ids that already have a fight row
// for the night (used to make RunNight re-entrant).
func (s *Store) PlayersWithFightTonight(ctx context.Context, night string) (map[string]bool, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT fp.user_id FROM fight_players fp JOIN fights f ON f.id = fp.fight_id WHERE f.night = $1`,
		night,
	)
	if err != nil {
		return nil, fmt.Errorf("store: fought players: %w", err)
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out[id] = true
	}
	return out, rows.Err()
}

// RefundedPlayersTonight returns users whose stake for night was already
// refunded (ledger idempotency key refund:{night}:{user_id}). A retried
// night run must not pair them again: their stake has left escrow.
func (s *Store) RefundedPlayersTonight(ctx context.Context, night string) (map[string]bool, error) {
	prefix := "refund:" + night + ":"
	rows, err := s.pool.Query(ctx,
		`SELECT substr(idempotency_key, length($1) + 1) FROM ledger_transactions
		 WHERE reason = 'fight_stake_refund' AND starts_with(idempotency_key, $1)`,
		prefix,
	)
	if err != nil {
		return nil, fmt.Errorf("store: refunded players: %w", err)
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out[id] = true
	}
	return out, rows.Err()
}

// --- Combatants & snapshots ---

// CombatStats is a player's fully-resolved fighting state for one night.
type CombatStats struct {
	UserID            string
	Level             int
	MMR               int
	CombatRating      int
	Power             int
	Guard             int
	Speed             int
	Tactics           int
	PrepPoints        int
	HasEffect         bool
	TacticItemName    string
	EquippedItemNames []string
}

// GetCombatStats resolves base stats + equipped item bonuses + prep points
// (earned on prepDay) + item-effect flag for a user.
func (s *Store) GetCombatStats(ctx context.Context, userID, prepDay string) (CombatStats, error) {
	ps, err := s.GetPlayerStats(ctx, userID)
	if err != nil {
		return CombatStats{}, err
	}
	loadout, err := s.GetLoadout(ctx, userID)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return CombatStats{}, err
	}
	cs := CombatStats{
		UserID: userID, Level: ps.Level, MMR: ps.MMR, CombatRating: ps.CombatRating,
		Power: ps.Power, Guard: ps.Guard, Speed: ps.Speed, Tactics: ps.Tactics,
	}
	// The ratings table is the live MMR source once fights have settled.
	if mmr, err := s.GetRating(ctx, userID); err == nil {
		cs.MMR = mmr
	}
	if loadout.UserID != "" {
		equippedIDs := []*string{loadout.HeadItemID, loadout.BodyItemID, loadout.GadgetItemID, loadout.TacticItemID}
		ids := []string{}
		for _, id := range equippedIDs {
			if id != nil {
				ids = append(ids, *id)
			}
		}
		if len(ids) > 0 {
			rows, err := s.pool.Query(ctx,
				`SELECT `+itemColumns+` FROM items i WHERE i.id = ANY($1) ORDER BY i.slot, i.name`, ids,
			)
			if err != nil {
				return CombatStats{}, fmt.Errorf("store: equipped items: %w", err)
			}
			defer rows.Close()
			for rows.Next() {
				var it Item
				if err := rows.Scan(&it.ID, &it.Name, &it.Slot, &it.Rarity, &it.AssetURL,
					&it.BasePower, &it.BaseGuard, &it.BaseSpeed, &it.BaseTactics,
					&it.Effect, &it.PriceCash, &it.PriceVoucher, &it.Active); err != nil {
					return CombatStats{}, err
				}
				cs.Power += it.BasePower
				cs.Guard += it.BaseGuard
				cs.Speed += it.BaseSpeed
				cs.Tactics += it.BaseTactics
				cs.EquippedItemNames = append(cs.EquippedItemNames, it.Name)
				if it.Slot == SlotTactic {
					cs.TacticItemName = it.Name
				}
				if it.Effect != nil && *it.Effect != "" {
					cs.HasEffect = true
				}
			}
			if err := rows.Err(); err != nil {
				return CombatStats{}, err
			}
		}
	}
	var prep int
	err = s.pool.QueryRow(ctx,
		`SELECT COALESCE(SUM(prep_points_earned), 0) FROM daily_task_progress
		 WHERE user_id = $1 AND day = $2`,
		userID, prepDay,
	).Scan(&prep)
	if err != nil {
		return CombatStats{}, fmt.Errorf("store: prep points: %w", err)
	}
	cs.PrepPoints = prep
	return cs, nil
}

// InsertSnapshot stores a matchmaking snapshot (idempotent per night+user).
func (s *Store) InsertSnapshot(ctx context.Context, night string, cs CombatStats, loadout map[string]any) error {
	_, err := s.pool.Exec(ctx,
		`INSERT INTO matchmaking_snapshots (night, user_id, mmr, combat_rating, level, loadout, risk_score)
		 VALUES ($1, $2, $3, $4, $5, $6, 0)
		 ON CONFLICT (night, user_id) DO NOTHING`,
		night, cs.UserID, cs.MMR, cs.CombatRating, cs.Level, loadout,
	)
	if err != nil {
		return fmt.Errorf("store: insert snapshot: %w", err)
	}
	return nil
}

// Snapshot represents a stored matchmaking row.
type Snapshot struct {
	UserID       string
	MMR          int
	CombatRating int
	Level        int
}

// ListSnapshots returns all snapshots for a night.
func (s *Store) ListSnapshots(ctx context.Context, night string) ([]Snapshot, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT user_id, mmr, combat_rating, level FROM matchmaking_snapshots WHERE night = $1`,
		night,
	)
	if err != nil {
		return nil, fmt.Errorf("store: list snapshots: %w", err)
	}
	defer rows.Close()
	out := []Snapshot{}
	for rows.Next() {
		var sn Snapshot
		if err := rows.Scan(&sn.UserID, &sn.MMR, &sn.CombatRating, &sn.Level); err != nil {
			return nil, err
		}
		out = append(out, sn)
	}
	return out, rows.Err()
}

// RecentOpponents returns the set of opponents the user fought on nights
// within the last `nights` nights before `night`.
func (s *Store) RecentOpponents(ctx context.Context, userID, night string, nights int) (map[string]bool, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT DISTINCT fp2.user_id
		 FROM fight_players fp1
		 JOIN fights f ON f.id = fp1.fight_id
		 JOIN fight_players fp2 ON fp2.fight_id = fp1.fight_id AND fp2.user_id <> fp1.user_id
		 WHERE fp1.user_id = $1
		   AND f.night < $2::date
		   AND f.night >= ($2::date - $3::integer)`,
		userID, night, nights,
	)
	if err != nil {
		return nil, fmt.Errorf("store: recent opponents: %w", err)
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out[id] = true
	}
	return out, rows.Err()
}

// --- Fights ---

// Fight is a row of the fights table.
type Fight struct {
	ID             string
	Night          string
	ConfigVersion  string
	Seed           int64
	Status         string
	SettledAt      *time.Time
	Explanation    []string
	Recommendation *string
	CreatedAt      time.Time
}

// FightPlayer is a row of fight_players.
type FightPlayer struct {
	FightID        string
	UserID         string
	Side           string
	Result         *string
	CoinsDelta     int64
	XPDelta        int64
	RatingDelta    int
	Explanation    []string
	Recommendation *string
}

// NewUUID generates a random RFC 4122 v4 UUID string (used to mint fight
// ids in Go so the deterministic seed can be derived before insert).
func NewUUID() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", fmt.Errorf("store: uuid: %w", err)
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16]), nil
}

// CreateFight inserts a pending fight with a caller-minted id (the seed is
// derived from that id + config version) and returns the id.
func (s *Store) CreateFight(ctx context.Context, tx pgx.Tx, id, night string, seed int64, configVersion string) (string, error) {
	if _, err := tx.Exec(ctx,
		`INSERT INTO fights (id, night, config_version, seed, status)
		 VALUES ($1, $2, $3, $4, 'PENDING')`,
		id, night, configVersion, seed,
	); err != nil {
		return "", fmt.Errorf("store: create fight: %w", err)
	}
	return id, nil
}

// InsertFightPlayer records one participant inside the caller's tx.
func (s *Store) InsertFightPlayer(ctx context.Context, tx pgx.Tx, fightID, userID, side string) error {
	if _, err := tx.Exec(ctx,
		`INSERT INTO fight_players (fight_id, user_id, side) VALUES ($1, $2, $3)`,
		fightID, userID, side,
	); err != nil {
		return fmt.Errorf("store: insert fight player: %w", err)
	}
	return nil
}

// InsertFightEvents bulk-inserts replay events inside the caller's tx.
// data is one JSON object per event, in seq order starting at 0.
func (s *Store) InsertFightEvents(ctx context.Context, tx pgx.Tx, fightID string, types, actors []string, data []map[string]any) error {
	for i := range types {
		if _, err := tx.Exec(ctx,
			`INSERT INTO fight_events (fight_id, seq, type, actor, data) VALUES ($1, $2, $3, $4, $5)`,
			fightID, i, types[i], actors[i], data[i],
		); err != nil {
			return fmt.Errorf("store: insert fight event %d: %w", i, err)
		}
	}
	return nil
}

// UpdateFightPlayerResult writes settlement deltas for one participant.
func (s *Store) UpdateFightPlayerResult(ctx context.Context, tx pgx.Tx, fightID, userID, result string, coinsDelta, xpDelta int64, ratingDelta int, explanation []string, recommendation *string) error {
	if _, err := tx.Exec(ctx,
		`UPDATE fight_players SET result = $3, coins_delta = $4, xp_delta = $5, rating_delta = $6,
		        explanation = $7, recommendation = $8
		 WHERE fight_id = $1 AND user_id = $2`,
		fightID, userID, result, coinsDelta, xpDelta, ratingDelta, explanation, recommendation,
	); err != nil {
		return fmt.Errorf("store: update fight player: %w", err)
	}
	return nil
}

// MarkFightSettled stamps the fight settled with its explanation. Returns
// false when the fight was already settled (callers skip settlement).
func (s *Store) MarkFightSettled(ctx context.Context, tx pgx.Tx, fightID string, explanation []string, recommendation *string) (bool, error) {
	tag, err := tx.Exec(ctx,
		`UPDATE fights SET status = 'SETTLED', settled_at = now(), explanation = $2, recommendation = $3
		 WHERE id = $1 AND settled_at IS NULL`,
		fightID, explanation, recommendation,
	)
	if err != nil {
		return false, fmt.Errorf("store: mark fight settled: %w", err)
	}
	return tag.RowsAffected() == 1, nil
}

// UpsertRating applies a new MMR and outcome to the ratings table.
func (s *Store) UpsertRating(ctx context.Context, tx pgx.Tx, userID string, newMMR int, result string) error {
	var col string
	switch result {
	case "WIN":
		col = "wins"
	case "LOSS":
		col = "losses"
	default:
		col = "draws"
	}
	// col is one of three fixed column names chosen above — never user input.
	_, err := tx.Exec(ctx,
		`INSERT INTO ratings (user_id, mmr, `+col+`, updated_at) VALUES ($1, $2, 1, now())
		 ON CONFLICT (user_id) DO UPDATE
		 SET mmr = $2, `+col+` = ratings.`+col+` + 1, updated_at = now()`,
		userID, newMMR,
	)
	if err != nil {
		return fmt.Errorf("store: upsert rating: %w", err)
	}
	return nil
}

// GetRating returns the user's current MMR from ratings (default 1000).
func (s *Store) GetRating(ctx context.Context, userID string) (int, error) {
	var mmr int
	err := s.pool.QueryRow(ctx, `SELECT mmr FROM ratings WHERE user_id = $1`, userID).Scan(&mmr)
	if errors.Is(err, pgx.ErrNoRows) {
		return BaseMMR, nil
	}
	if err != nil {
		return 0, fmt.Errorf("store: get rating: %w", err)
	}
	return mmr, nil
}

// --- Audit ---

// InsertAuditLog appends an audit_logs row (actor may be nil for system).
func (s *Store) InsertAuditLog(ctx context.Context, actorUserID *string, action, targetType, targetID string, metadata map[string]any) error {
	if metadata == nil {
		metadata = map[string]any{}
	}
	_, err := s.pool.Exec(ctx,
		`INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata)
		 VALUES ($1, $2, $3, $4, $5)`,
		actorUserID, action, targetType, targetID, metadata,
	)
	if err != nil {
		return fmt.Errorf("store: insert audit log: %w", err)
	}
	return nil
}

// --- Battle endpoint queries ---

// RecentResults maps the user's last `limit` fight results to W/L/D form.
func (s *Store) RecentResults(ctx context.Context, userID string, limit int) ([]string, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT fp.result FROM fight_players fp
		 JOIN fights f ON f.id = fp.fight_id
		 WHERE fp.user_id = $1 AND fp.result IS NOT NULL
		 ORDER BY f.night DESC, f.settled_at DESC
		 LIMIT $2`,
		userID, limit,
	)
	if err != nil {
		return nil, fmt.Errorf("store: recent results: %w", err)
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var r string
		if err := rows.Scan(&r); err != nil {
			return nil, err
		}
		switch r {
		case "WIN":
			out = append(out, "W")
		case "LOSS":
			out = append(out, "L")
		default:
			out = append(out, "D")
		}
	}
	return out, rows.Err()
}

// PoolIntel is the aggregate opponent intel over tonight's locked pool.
type PoolIntel struct {
	CombatRatingBand string
	CommonTactics    []string
}

// GetPoolIntel aggregates tonight's locked pool: CR band (min/max rounded
// to 100s) and the top 3 most common equipped tactic item names.
func (s *Store) GetPoolIntel(ctx context.Context, night string) (PoolIntel, error) {
	var intel PoolIntel
	var minCR, maxCR *int
	err := s.pool.QueryRow(ctx,
		`SELECT MIN(ps.combat_rating), MAX(ps.combat_rating)
		 FROM loadout_locks ll JOIN player_stats ps ON ps.user_id = ll.user_id
		 WHERE ll.locked_for = $1`,
		night,
	).Scan(&minCR, &maxCR)
	if err != nil {
		return PoolIntel{}, fmt.Errorf("store: pool intel band: %w", err)
	}
	if minCR != nil && maxCR != nil {
		intel.CombatRatingBand = fmt.Sprintf("%d-%d", *minCR/100*100, ((*maxCR+99)/100)*100)
	}
	intel.CommonTactics = []string{}
	rows, err := s.pool.Query(ctx,
		`SELECT i.name, count(*) AS n
		 FROM loadout_locks ll
		 JOIN loadouts l ON l.user_id = ll.user_id
		 JOIN items i ON i.id = l.tactic_item_id
		 WHERE ll.locked_for = $1
		 GROUP BY i.name ORDER BY n DESC, i.name LIMIT 3`,
		night,
	)
	if err != nil {
		return PoolIntel{}, fmt.Errorf("store: pool intel tactics: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var name string
		var n int
		if err := rows.Scan(&name, &n); err != nil {
			return PoolIntel{}, err
		}
		intel.CommonTactics = append(intel.CommonTactics, name)
	}
	return intel, rows.Err()
}

// FightSummary is the caller's view of one finished fight.
type FightSummary struct {
	ID          string
	Result      string
	CoinsDelta  int64
	XPDelta     int64
	RatingDelta int
	FoughtAt    time.Time
}

// LatestFightSummary returns the user's most recent settled fight.
func (s *Store) LatestFightSummary(ctx context.Context, userID string) (FightSummary, error) {
	var fs FightSummary
	err := s.pool.QueryRow(ctx,
		`SELECT f.id, fp.result, fp.coins_delta, fp.xp_delta, fp.rating_delta, f.settled_at
		 FROM fight_players fp JOIN fights f ON f.id = fp.fight_id
		 WHERE fp.user_id = $1 AND f.settled_at IS NOT NULL
		 ORDER BY f.settled_at DESC LIMIT 1`,
		userID,
	).Scan(&fs.ID, &fs.Result, &fs.CoinsDelta, &fs.XPDelta, &fs.RatingDelta, &fs.FoughtAt)
	if err != nil {
		return FightSummary{}, err
	}
	return fs, nil
}

// FightEventRow is a stored replay event.
type FightEventRow struct {
	Seq   int
	Type  string
	Actor string
	Data  map[string]any
}

// GetFightForParticipant loads a fight plus the caller's participant row.
// Returns pgx.ErrNoRows when the caller is not a participant.
func (s *Store) GetFightForParticipant(ctx context.Context, fightID, userID string) (Fight, FightPlayer, error) {
	var f Fight
	var fp FightPlayer
	err := s.pool.QueryRow(ctx,
		`SELECT f.id, f.night::text, f.config_version, f.seed, f.status, f.settled_at,
		        f.explanation, f.recommendation, f.created_at,
		        fp.fight_id, fp.user_id, fp.side, fp.result, fp.coins_delta, fp.xp_delta, fp.rating_delta,
		        fp.explanation, fp.recommendation
		 FROM fights f JOIN fight_players fp ON fp.fight_id = f.id AND fp.user_id = $2
		 WHERE f.id = $1`,
		fightID, userID,
	).Scan(&f.ID, &f.Night, &f.ConfigVersion, &f.Seed, &f.Status, &f.SettledAt,
		&f.Explanation, &f.Recommendation, &f.CreatedAt,
		&fp.FightID, &fp.UserID, &fp.Side, &fp.Result, &fp.CoinsDelta, &fp.XPDelta, &fp.RatingDelta,
		&fp.Explanation, &fp.Recommendation)
	if err != nil {
		return Fight{}, FightPlayer{}, err
	}
	return f, fp, nil
}

// OtherFighter returns the other participant of a fight, or "" when the
// other side is not a player (a dummy or a ghost).
func (s *Store) OtherFighter(ctx context.Context, fightID, userID string) (string, error) {
	var id string
	err := s.pool.QueryRow(ctx,
		`SELECT user_id::text FROM fight_players WHERE fight_id = $1 AND user_id <> $2 LIMIT 1`,
		fightID, userID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return id, err
}

// ListFightEvents returns a fight's replay events ordered by seq.
func (s *Store) ListFightEvents(ctx context.Context, fightID string) ([]FightEventRow, error) {
	rows, err := s.pool.Query(ctx,
		`SELECT seq, type, actor, data FROM fight_events WHERE fight_id = $1 ORDER BY seq`,
		fightID,
	)
	if err != nil {
		return nil, fmt.Errorf("store: list fight events: %w", err)
	}
	defer rows.Close()
	out := []FightEventRow{}
	for rows.Next() {
		var e FightEventRow
		if err := rows.Scan(&e.Seq, &e.Type, &e.Actor, &e.Data); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}
