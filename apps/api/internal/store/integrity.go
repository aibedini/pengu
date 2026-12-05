package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"pengu/internal/integrity"
)

// RecordLoginIP stores the keyed hash of a sign-in IP.
func (s *Store) RecordLoginIP(ctx context.Context, userID, ipHash string) error {
	_, err := s.pool.Exec(ctx, `
		INSERT INTO login_ips (user_id, ip_hash) VALUES ($1, $2)
		ON CONFLICT (user_id, ip_hash) DO UPDATE SET last_seen = now()`, userID, ipHash)
	return err
}

// groupLinks reads (key, user) rows and links users sharing a key, unless
// more than integrity.MaxIPGroup accounts share it (a shared network or an
// exchange's hot wallet says nothing about who is who).
func (s *Store) groupLinks(ctx context.Context, reason, sql string) ([]integrity.Link, error) {
	rows, err := s.pool.Query(ctx, sql)
	if err != nil {
		return nil, fmt.Errorf("store: %s links: %w", reason, err)
	}
	defer rows.Close()
	byKey := map[string][]string{}
	for rows.Next() {
		var key, user string
		if err := rows.Scan(&key, &user); err != nil {
			return nil, err
		}
		byKey[key] = append(byKey[key], user)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	links := integrity.IPLinks(byKey)
	for i := range links {
		links[i].Reason = reason
	}
	return links, nil
}

// RebuildClusters recomputes the linked-account clusters from referrals,
// shared wallets and shared sign-in IPs, and replaces the table. Returns
// the number of clusters.
func (s *Store) RebuildClusters(ctx context.Context) (int, error) {
	var links []integrity.Link
	rows, err := s.pool.Query(ctx, `SELECT referrer_user_id::text, referred_user_id::text FROM referrals`)
	if err != nil {
		return 0, fmt.Errorf("store: referral links: %w", err)
	}
	for rows.Next() {
		var a, b string
		if err := rows.Scan(&a, &b); err != nil {
			rows.Close()
			return 0, err
		}
		links = append(links, integrity.Link{A: a, B: b, Reason: "REFERRAL"})
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}
	wallet, err := s.groupLinks(ctx, "WALLET", `
		SELECT addr, user_id::text FROM (
		  SELECT lower(address) AS addr, user_id FROM wallets
		  UNION SELECT lower(sender), user_id FROM deposits WHERE sender IS NOT NULL AND sender <> ''
		  UNION SELECT lower(wallet_address), user_id FROM withdrawals WHERE wallet_address IS NOT NULL AND wallet_address <> ''
		) w ORDER BY addr, user_id`)
	if err != nil {
		return 0, err
	}
	ip, err := s.groupLinks(ctx, "IP", `
		SELECT ip_hash, user_id::text FROM login_ips
		 WHERE last_seen > now() - interval '30 days' ORDER BY ip_hash, user_id`)
	if err != nil {
		return 0, err
	}
	links = append(append(links, wallet...), ip...)
	clusters := integrity.Build(links)

	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	if _, err := tx.Exec(ctx, `DELETE FROM account_clusters`); err != nil {
		return 0, err
	}
	var users, ids []string
	var reasons [][]string
	for _, c := range clusters {
		for _, m := range c.Members {
			users, ids, reasons = append(users, m), append(ids, c.ID), append(reasons, c.Reasons)
		}
	}
	for i := range users {
		if _, err := tx.Exec(ctx, `INSERT INTO account_clusters (user_id, cluster_id, reasons) VALUES ($1, $2, $3)`,
			users[i], ids[i], reasons[i]); err != nil {
			return 0, fmt.Errorf("store: write cluster: %w", err)
		}
	}
	return len(clusters), tx.Commit(ctx)
}

// ClusterMap maps every clustered user to their cluster id.
func (s *Store) ClusterMap(ctx context.Context) (map[string]string, error) {
	rows, err := s.pool.Query(ctx, `SELECT user_id::text, cluster_id FROM account_clusters`)
	if err != nil {
		return nil, fmt.Errorf("store: clusters: %w", err)
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var u, c string
		if err := rows.Scan(&u, &c); err != nil {
			return nil, err
		}
		out[u] = c
	}
	return out, rows.Err()
}

// SameCluster reports whether two users are linked accounts.
func (s *Store) SameCluster(ctx context.Context, a, b string) (bool, error) {
	var same bool
	err := s.pool.QueryRow(ctx, `
		SELECT EXISTS (SELECT 1 FROM account_clusters x JOIN account_clusters y ON y.cluster_id = x.cluster_id
		 WHERE x.user_id = $1 AND y.user_id = $2)`, a, b).Scan(&same)
	return same, err
}

// StakedNightHistory lists staked (non-practice) night fight results from
// `days` nights before `night` up to it, oldest first.
func (s *Store) StakedNightHistory(ctx context.Context, night string, days int) ([]integrity.NightResult, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT f.night::text, me.user_id::text, op.user_id::text, me.result
		  FROM fights f
		  JOIN fight_players me ON me.fight_id = f.id AND me.result IS NOT NULL
		  JOIN fight_players op ON op.fight_id = f.id AND op.user_id <> me.user_id
		 WHERE f.night BETWEEN $1::date - $2::int AND $1::date
		   AND NOT EXISTS (SELECT 1 FROM night_practice p WHERE p.night = f.night AND p.user_id = me.user_id)
		 ORDER BY f.night, f.id, me.user_id`, night, days)
	if err != nil {
		return nil, fmt.Errorf("store: night history: %w", err)
	}
	defer rows.Close()
	var out []integrity.NightResult
	for rows.Next() {
		var r integrity.NightResult
		if err := rows.Scan(&r.Night, &r.UserID, &r.Opponent, &r.Result); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

// SharedIPPairs returns the pairs of users (lower id first) who fought on
// the night and share a sign-in IP hash.
func (s *Store) SharedIPPairs(ctx context.Context, night string) (map[[2]string]bool, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT DISTINCT least(a.user_id, b.user_id)::text, greatest(a.user_id, b.user_id)::text
		  FROM fights f
		  JOIN fight_players a ON a.fight_id = f.id
		  JOIN fight_players b ON b.fight_id = f.id AND b.user_id <> a.user_id
		  JOIN login_ips ia ON ia.user_id = a.user_id
		  JOIN login_ips ib ON ib.user_id = b.user_id AND ib.ip_hash = ia.ip_hash
		 WHERE f.night = $1`, night)
	if err != nil {
		return nil, fmt.Errorf("store: shared ip pairs: %w", err)
	}
	defer rows.Close()
	out := map[[2]string]bool{}
	for rows.Next() {
		var a, b string
		if err := rows.Scan(&a, &b); err != nil {
			return nil, err
		}
		out[[2]string{a, b}] = true
	}
	return out, rows.Err()
}

// InsertRiskFlags stores tank-watch flags for the night (idempotent).
func (s *Store) InsertRiskFlags(ctx context.Context, night string, flags []integrity.Flag) (int, error) {
	n := 0
	for _, f := range flags {
		var other *string
		if f.Detail == nil {
			f.Detail = map[string]any{}
		}
		if f.OtherID != "" {
			other = &f.OtherID
		}
		tag, err := s.pool.Exec(ctx, `
			INSERT INTO risk_flags (user_id, other_id, kind, night, detail) VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (user_id, kind, night) DO NOTHING`, f.UserID, other, f.Kind, night, f.Detail)
		if err != nil {
			return n, fmt.Errorf("store: risk flag: %w", err)
		}
		n += int(tag.RowsAffected())
	}
	return n, nil
}

// RiskFlag is one tank-watch flag as the admin console lists it.
type RiskFlag struct {
	ID         int64          `json:"id"`
	UserID     string         `json:"userId"`
	Username   string         `json:"username"`
	OtherID    *string        `json:"otherId"`
	OtherName  *string        `json:"otherUsername"`
	Kind       string         `json:"kind"`
	Night      string         `json:"night"`
	Detail     map[string]any `json:"detail"`
	Cluster    *string        `json:"clusterId"`
	CreatedAt  time.Time      `json:"createdAt"`
	ResolvedAt *time.Time     `json:"resolvedAt"`
	Resolution *string        `json:"resolution"`
}

// ListRiskFlags returns the newest flags, open ones only when openOnly.
func (s *Store) ListRiskFlags(ctx context.Context, openOnly bool, limit int) ([]RiskFlag, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT rf.id, rf.user_id::text, u.username::text, rf.other_id::text, o.username::text, rf.kind, rf.night::text,
		       rf.detail, ac.cluster_id, rf.created_at, rf.resolved_at, rf.resolution
		  FROM risk_flags rf JOIN users u ON u.id = rf.user_id
		  LEFT JOIN users o ON o.id = rf.other_id
		  LEFT JOIN account_clusters ac ON ac.user_id = rf.user_id
		 WHERE NOT $1 OR rf.resolved_at IS NULL
		 ORDER BY rf.created_at DESC, rf.id DESC LIMIT $2`, openOnly, limit)
	if err != nil {
		return nil, fmt.Errorf("store: risk flags: %w", err)
	}
	defer rows.Close()
	out := []RiskFlag{}
	for rows.Next() {
		var f RiskFlag
		if err := rows.Scan(&f.ID, &f.UserID, &f.Username, &f.OtherID, &f.OtherName, &f.Kind, &f.Night,
			&f.Detail, &f.Cluster, &f.CreatedAt, &f.ResolvedAt, &f.Resolution); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

// ErrFlagResolved: the flag was already resolved (or does not exist).
var ErrFlagResolved = errors.New("store: risk flag not open")

// ResolveRiskFlag closes an open flag inside the caller's transaction (the
// caller writes the admin audit row in the same transaction).
func (s *Store) ResolveRiskFlag(ctx context.Context, tx pgx.Tx, id int64, adminID, resolution string) (string, error) {
	var userID string
	err := tx.QueryRow(ctx, `
		UPDATE risk_flags SET resolved_at = now(), resolved_by = $2, resolution = $3
		 WHERE id = $1 AND resolved_at IS NULL RETURNING user_id::text`, id, adminID, resolution).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrFlagResolved
	}
	return userID, err
}
