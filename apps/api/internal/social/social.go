// Package social implements in-game messaging (private messages and a chat
// room per district), blocks, and the player's notification feed. Reads are
// keyset-paginated on indexed ids so polling clients stay cheap at scale.
package social

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"
	"unicode"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// MaxBody is the longest message accepted, in characters.
const MaxBody = 500

// PageSize is the number of messages or notifications returned per page.
const PageSize = 50

// Notification kinds.
const (
	KindMessage         = "message"
	KindBuildComplete   = "build_complete"
	KindFightResult     = "fight_result"
	KindTurfResult      = "turf_result"
	KindAchievement     = "achievement"
	KindStreak          = "streak"
	KindTradeSold       = "trade_sold" // written by hideout.Buy
	KindMentor          = "mentor"
	KindOpponentReady   = "opponent_ready" // written by night.PairNight
	KindRivalryRequest  = "rivalry_request"
	KindRivalryAccepted = "rivalry_accepted"
	KindSeasonReward    = "season_reward" // written by night.CloseSeasons
	KindMissionDone     = "mission_done"
	KindRaided          = "raided"       // written by hideout.Raid
	KindScoutCaught     = "scout_caught" // written by hideout.Scout
)

// Errors mapped to 4xx by handlers.
var (
	ErrEmptyBody     = errors.New("social: message is empty")
	ErrBodyTooLong   = errors.New("social: message is too long")
	ErrUnknownPlayer = errors.New("social: unknown player")
	ErrSelf          = errors.New("social: cannot message yourself")
	ErrBlocked       = errors.New("social: this player does not accept your messages")
	ErrNoDistrict    = errors.New("social: no hideout yet")
)

// DBTX is satisfied by *pgxpool.Pool and pgx.Tx.
type DBTX interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// Service is the social layer.
type Service struct{ pool *pgxpool.Pool }

// New builds a Service.
func New(pool *pgxpool.Pool) *Service { return &Service{pool: pool} }

// Message is one chat line.
type Message struct {
	ID        int64     `json:"id"`
	From      string    `json:"from"`
	Mine      bool      `json:"mine"`
	Body      string    `json:"body"`
	CreatedAt time.Time `json:"createdAt"`
	Read      bool      `json:"read"`
}

// Conversation summarises a DM thread with one peer.
type Conversation struct {
	Peer        string    `json:"peer"`
	LastBody    string    `json:"lastBody"`
	LastMine    bool      `json:"lastMine"`
	LastAt      time.Time `json:"lastAt"`
	UnreadCount int       `json:"unreadCount"`
}

// Notification is one feed entry.
type Notification struct {
	ID        int64          `json:"id"`
	Kind      string         `json:"kind"`
	Payload   map[string]any `json:"payload"`
	CreatedAt time.Time      `json:"createdAt"`
	Read      bool           `json:"read"`
}

// CleanBody trims a message, drops control characters (keeping newlines)
// and enforces the length limit.
func CleanBody(raw string) (string, error) {
	b := strings.Map(func(r rune) rune {
		if r == '\n' {
			return r
		}
		if unicode.IsControl(r) {
			return -1
		}
		return r
	}, raw)
	b = strings.TrimSpace(b)
	if b == "" {
		return "", ErrEmptyBody
	}
	if len([]rune(b)) > MaxBody {
		return "", ErrBodyTooLong
	}
	return b, nil
}

// Notify adds a notification inside the caller's transaction.
func Notify(ctx context.Context, q DBTX, userID, kind string, payload map[string]any) error {
	if payload == nil {
		payload = map[string]any{}
	}
	if _, err := q.Exec(ctx,
		`INSERT INTO notifications (user_id, kind, payload) VALUES ($1, $2, $3)`, userID, kind, payload); err != nil {
		return fmt.Errorf("social: notify: %w", err)
	}
	return nil
}

func (s *Service) userIDByName(ctx context.Context, q DBTX, username string) (string, string, error) {
	var id, name string
	err := q.QueryRow(ctx, `SELECT id, username FROM users WHERE username = $1`, strings.TrimSpace(username)).Scan(&id, &name)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", ErrUnknownPlayer
	}
	return id, name, err
}

// SendDM sends a private message. The recipient gets at most one unread
// "message" notification per sender, so a chatty peer can't flood the feed.
func (s *Service) SendDM(ctx context.Context, senderID, senderName, toUsername, rawBody string) (Message, error) {
	body, err := CleanBody(rawBody)
	if err != nil {
		return Message{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Message{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	toID, _, err := s.userIDByName(ctx, tx, toUsername)
	if err != nil {
		return Message{}, err
	}
	if toID == senderID {
		return Message{}, ErrSelf
	}
	var blocked bool
	if err := tx.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM user_blocks WHERE user_id = $1 AND blocked_id = $2)`, toID, senderID).Scan(&blocked); err != nil {
		return Message{}, err
	}
	if blocked {
		return Message{}, ErrBlocked
	}
	m := Message{From: senderName, Mine: true, Body: body}
	if err := tx.QueryRow(ctx,
		`INSERT INTO messages (sender_id, recipient_id, body) VALUES ($1, $2, $3) RETURNING id, created_at`,
		senderID, toID, body).Scan(&m.ID, &m.CreatedAt); err != nil {
		return Message{}, fmt.Errorf("social: send: %w", err)
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO notifications (user_id, kind, payload)
		SELECT $1, 'message', jsonb_build_object('from', $2::text)
		 WHERE NOT EXISTS (SELECT 1 FROM notifications
		                    WHERE user_id = $1 AND kind = 'message' AND read_at IS NULL
		                      AND payload->>'from' = $2::text)`, toID, senderName); err != nil {
		return Message{}, fmt.Errorf("social: notify dm: %w", err)
	}
	return m, tx.Commit(ctx)
}

// Conversations lists the player's DM threads, newest first.
func (s *Service) Conversations(ctx context.Context, userID string) ([]Conversation, error) {
	rows, err := s.pool.Query(ctx, `
		WITH mine AS (
			(SELECT recipient_id AS peer, id, body, true AS mine, created_at
			   FROM messages WHERE sender_id = $1 AND recipient_id IS NOT NULL ORDER BY id DESC LIMIT 500)
			UNION ALL
			(SELECT sender_id AS peer, id, body, false AS mine, created_at
			   FROM messages WHERE recipient_id = $1 ORDER BY id DESC LIMIT 500)
		), latest AS (
			SELECT DISTINCT ON (peer) peer, id, body, mine, created_at FROM mine ORDER BY peer, id DESC
		)
		SELECT u.username, l.body, l.mine, l.created_at, l.id,
		       (SELECT count(*) FROM messages x
		         WHERE x.recipient_id = $1 AND x.sender_id = l.peer AND x.read_at IS NULL)
		  FROM latest l JOIN users u ON u.id = l.peer`, userID)
	if err != nil {
		return nil, fmt.Errorf("social: conversations: %w", err)
	}
	defer rows.Close()
	type row struct {
		c  Conversation
		id int64
	}
	var all []row
	for rows.Next() {
		var r row
		if err := rows.Scan(&r.c.Peer, &r.c.LastBody, &r.c.LastMine, &r.c.LastAt, &r.id, &r.c.UnreadCount); err != nil {
			return nil, err
		}
		all = append(all, r)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	sort.Slice(all, func(i, j int) bool { return all[i].id > all[j].id })
	out := make([]Conversation, 0, len(all))
	for i, r := range all {
		if i == PageSize {
			break
		}
		out = append(out, r.c)
	}
	return out, nil
}

// Thread returns the DM history with a peer, oldest first: the newest page,
// or the page before `before` when set. Messages from the peer are marked
// read.
func (s *Service) Thread(ctx context.Context, userID, userName, peerName string, before int64) ([]Message, error) {
	peerID, peer, err := s.userIDByName(ctx, s.pool, peerName)
	if err != nil {
		return nil, err
	}
	if before <= 0 {
		before = 1<<62 - 1
	}
	rows, err := s.pool.Query(ctx, `
		SELECT id, sender_id = $1, body, created_at, read_at IS NOT NULL FROM messages
		 WHERE ((sender_id = $1 AND recipient_id = $2) OR (sender_id = $2 AND recipient_id = $1))
		   AND id < $3
		 ORDER BY id DESC LIMIT $4`, userID, peerID, before, PageSize)
	if err != nil {
		return nil, fmt.Errorf("social: thread: %w", err)
	}
	defer rows.Close()
	out := []Message{}
	for rows.Next() {
		var m Message
		if err := rows.Scan(&m.ID, &m.Mine, &m.Body, &m.CreatedAt, &m.Read); err != nil {
			return nil, err
		}
		m.From = peer
		if m.Mine {
			m.From = userName
		}
		out = append(out, m)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}
	if _, err := s.pool.Exec(ctx,
		`UPDATE messages SET read_at = now() WHERE recipient_id = $1 AND sender_id = $2 AND read_at IS NULL`,
		userID, peerID); err != nil {
		return nil, fmt.Errorf("social: mark read: %w", err)
	}
	if _, err := s.pool.Exec(ctx,
		`UPDATE notifications SET read_at = now()
		  WHERE user_id = $1 AND kind = 'message' AND read_at IS NULL AND payload->>'from' = $2`,
		userID, peer); err != nil {
		return nil, fmt.Errorf("social: mark dm notification: %w", err)
	}
	return out, nil
}

func (s *Service) districtOf(ctx context.Context, userID string) (int, error) {
	var id int
	err := s.pool.QueryRow(ctx, `SELECT district_id FROM hideouts WHERE user_id = $1 AND is_home`, userID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, ErrNoDistrict
	}
	return id, err
}

// DistrictRoom returns the player's district chat: the latest page, or only
// messages after `after` (for polling), oldest first. Lines from players
// the viewer blocked are hidden.
func (s *Service) DistrictRoom(ctx context.Context, userID string, after int64) (int, []Message, error) {
	district, err := s.districtOf(ctx, userID)
	if err != nil {
		return 0, nil, err
	}
	rows, err := s.pool.Query(ctx, `
		SELECT m.id, u.username, m.sender_id = $1, m.body, m.created_at FROM messages m
		  JOIN users u ON u.id = m.sender_id
		 WHERE m.district_id = $2 AND m.id > $3
		   AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE b.user_id = $1 AND b.blocked_id = m.sender_id)
		 ORDER BY m.id DESC LIMIT $4`, userID, district, after, PageSize)
	if err != nil {
		return 0, nil, fmt.Errorf("social: room: %w", err)
	}
	defer rows.Close()
	out := []Message{}
	for rows.Next() {
		var m Message
		if err := rows.Scan(&m.ID, &m.From, &m.Mine, &m.Body, &m.CreatedAt); err != nil {
			return 0, nil, err
		}
		m.Read = true
		out = append(out, m)
	}
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}
	return district, out, rows.Err()
}

// PostDistrict posts to the player's district room.
func (s *Service) PostDistrict(ctx context.Context, userID, userName, rawBody string) (Message, error) {
	body, err := CleanBody(rawBody)
	if err != nil {
		return Message{}, err
	}
	district, err := s.districtOf(ctx, userID)
	if err != nil {
		return Message{}, err
	}
	m := Message{From: userName, Mine: true, Body: body, Read: true}
	if err := s.pool.QueryRow(ctx,
		`INSERT INTO messages (sender_id, district_id, body) VALUES ($1, $2, $3) RETURNING id, created_at`,
		userID, district, body).Scan(&m.ID, &m.CreatedAt); err != nil {
		return Message{}, fmt.Errorf("social: post room: %w", err)
	}
	return m, nil
}

// SetBlocked blocks or unblocks a player.
func (s *Service) SetBlocked(ctx context.Context, userID, username string, blocked bool) error {
	targetID, _, err := s.userIDByName(ctx, s.pool, username)
	if err != nil {
		return err
	}
	if targetID == userID {
		return ErrSelf
	}
	if blocked {
		_, err = s.pool.Exec(ctx,
			`INSERT INTO user_blocks (user_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, userID, targetID)
	} else {
		_, err = s.pool.Exec(ctx, `DELETE FROM user_blocks WHERE user_id = $1 AND blocked_id = $2`, userID, targetID)
	}
	return err
}

// Notifications returns the newest page of the feed.
func (s *Service) Notifications(ctx context.Context, userID string) ([]Notification, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT id, kind, payload, created_at, read_at IS NOT NULL FROM notifications
		 WHERE user_id = $1 ORDER BY id DESC LIMIT $2`, userID, PageSize)
	if err != nil {
		return nil, fmt.Errorf("social: notifications: %w", err)
	}
	defer rows.Close()
	out := []Notification{}
	for rows.Next() {
		var n Notification
		if err := rows.Scan(&n.ID, &n.Kind, &n.Payload, &n.CreatedAt, &n.Read); err != nil {
			return nil, err
		}
		out = append(out, n)
	}
	return out, rows.Err()
}

// MarkNotificationsRead marks the whole feed read.
func (s *Service) MarkNotificationsRead(ctx context.Context, userID string) error {
	_, err := s.pool.Exec(ctx, `UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL`, userID)
	return err
}

// Unread returns unread DM and notification counts (both index-only on
// partial indexes), for the nav badge.
func (s *Service) Unread(ctx context.Context, userID string) (messages, notifications int, err error) {
	err = s.pool.QueryRow(ctx, `
		SELECT (SELECT count(*) FROM messages WHERE recipient_id = $1 AND read_at IS NULL),
		       (SELECT count(*) FROM notifications WHERE user_id = $1 AND read_at IS NULL)`, userID).
		Scan(&messages, &notifications)
	return messages, notifications, err
}
