package notify

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math/big"
	"net/http"
	"strings"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"pengu/internal/config"
)

// Channels.
const (
	Telegram = "telegram"
	Bale     = "bale"
)

// ErrUnknownChannel is returned for a channel that is not configured.
var ErrUnknownChannel = errors.New("notify: channel not available")

type bot struct {
	channel string
	base    string // https://api.telegram.org/bot<token>
	name    string
}

// Service sends notifications out and links bot chats to players.
type Service struct {
	pool   *pgxpool.Pool
	cfg    config.Config
	loc    *time.Location
	bots   map[string]bot
	client *http.Client
}

func New(pool *pgxpool.Pool, cfg config.Config) *Service {
	loc, err := time.LoadLocation(cfg.GameTimezone)
	if err != nil {
		loc = time.UTC
	}
	s := &Service{pool: pool, cfg: cfg, loc: loc, bots: map[string]bot{}, client: &http.Client{Timeout: 40 * time.Second}}
	if cfg.TelegramBotToken != "" && cfg.TelegramBotName != "" {
		s.bots[Telegram] = bot{Telegram, cfg.TelegramAPIBase + "/bot" + cfg.TelegramBotToken, cfg.TelegramBotName}
	}
	if cfg.BaleBotToken != "" && cfg.BaleBotName != "" {
		s.bots[Bale] = bot{Bale, cfg.BaleAPIBase + "/bot" + cfg.BaleBotToken, cfg.BaleBotName}
	}
	return s
}

// PushEnabled reports whether browser push is configured.
func (s *Service) PushEnabled() bool {
	return s.cfg.VAPIDPublicKey != "" && s.cfg.VAPIDPrivateKey != ""
}

// BotName returns the configured bot username for a channel, or "".
func (s *Service) BotName(channel string) string { return s.bots[channel].name }

// BotURL is the deep link that opens the bot chat with a start code.
func BotURL(channel, name, code string) string {
	if channel == Bale {
		return "https://ble.ir/" + name + "?start=" + code
	}
	return "https://t.me/" + name + "?start=" + code
}

const codeChars = "abcdefghjkmnpqrstuvwxyz23456789"

func newCode() string {
	b := make([]byte, 10)
	for i := range b {
		n, _ := rand.Int(rand.Reader, big.NewInt(int64(len(codeChars))))
		b[i] = codeChars[n.Int64()]
	}
	return string(b)
}

// LinkCode makes a 30-minute code the player sends to the bot.
func (s *Service) LinkCode(ctx context.Context, userID, channel string) (code, url string, err error) {
	b, ok := s.bots[channel]
	if !ok {
		return "", "", ErrUnknownChannel
	}
	code = newCode()
	if _, err := s.pool.Exec(ctx, `DELETE FROM notify_link_codes WHERE expires_at < now() OR (user_id = $1 AND channel = $2)`, userID, channel); err != nil {
		return "", "", err
	}
	if _, err := s.pool.Exec(ctx, `INSERT INTO notify_link_codes (code, user_id, channel, expires_at) VALUES ($1, $2, $3, now() + interval '30 minutes')`,
		code, userID, channel); err != nil {
		return "", "", err
	}
	return code, BotURL(channel, b.name, code), nil
}

// ---------- delivery ----------

type pending struct {
	id      int64
	userID  string
	kind    string
	payload map[string]any
	created time.Time
}

// inQuietHours: 23:30 to 08:00 game time.
func (s *Service) inQuietHours(now time.Time) bool {
	l := now.In(s.loc)
	m := l.Hour()*60 + l.Minute()
	return m >= 23*60+30 || m < 8*60
}

// Dispatch sends one batch of new notifications. It returns how many rows
// it handled (sent or skipped). Rows older than 30 minutes are skipped, so
// an outage never ends in a flood of stale buzzes.
func (s *Service) Dispatch(ctx context.Context, batch int) (int, error) {
	rows, err := s.pool.Query(ctx, `SELECT id, user_id::text, kind, payload, created_at FROM notifications
		WHERE pushed_at IS NULL ORDER BY id LIMIT $1`, batch)
	if err != nil {
		return 0, err
	}
	var list []pending
	for rows.Next() {
		var p pending
		if err := rows.Scan(&p.id, &p.userID, &p.kind, &p.payload, &p.created); err == nil {
			list = append(list, p)
		}
	}
	rows.Close()
	if len(list) == 0 {
		return 0, nil
	}
	now := time.Now()
	quiet := s.inQuietHours(now)
	ids := make([]int64, 0, len(list))
	for _, p := range list {
		ids = append(ids, p.id)
		if now.Sub(p.created) > 30*time.Minute {
			continue
		}
		msg, ok := Render(p.kind, p.payload)
		if !ok {
			continue
		}
		s.deliver(ctx, p.userID, p.kind, msg, quiet)
	}
	_, err = s.pool.Exec(ctx, `UPDATE notifications SET pushed_at = now() WHERE id = ANY($1)`, ids)
	return len(list), err
}

func (s *Service) deliver(ctx context.Context, userID, kind string, msg Message, quiet bool) {
	var muted, wantsQuiet bool
	err := s.pool.QueryRow(ctx, `SELECT muted, quiet FROM notify_prefs WHERE user_id = $1`, userID).Scan(&muted, &wantsQuiet)
	if errors.Is(err, pgx.ErrNoRows) {
		wantsQuiet = true
	}
	if muted || (quiet && wantsQuiet && !Urgent(kind)) {
		return
	}
	rows, err := s.pool.Query(ctx, `SELECT channel, chat_id FROM notify_links WHERE user_id = $1`, userID)
	if err == nil {
		type link struct {
			ch   string
			chat int64
		}
		var links []link
		for rows.Next() {
			var l link
			if rows.Scan(&l.ch, &l.chat) == nil {
				links = append(links, l)
			}
		}
		rows.Close()
		for _, l := range links {
			if b, ok := s.bots[l.ch]; ok {
				text := msg.Title + "\n" + msg.Body + "\n" + s.cfg.PublicAppURL + msg.Path
				if err := s.sendBot(ctx, b, l.chat, text); err != nil {
					log.Printf("notify: %s send: %v", l.ch, err)
				}
			}
		}
	}
	if s.PushEnabled() {
		s.sendPush(ctx, userID, msg)
	}
}

func (s *Service) sendBot(ctx context.Context, b bot, chatID int64, text string) error {
	body, _ := json.Marshal(map[string]any{"chat_id": chatID, "text": text, "disable_web_page_preview": true})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, b.base+"/sendMessage", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := s.client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	_, _ = io.Copy(io.Discard, res.Body)
	if res.StatusCode == http.StatusForbidden {
		// The player blocked the bot: forget the chat.
		_, _ = s.pool.Exec(ctx, `DELETE FROM notify_links WHERE channel = $1 AND chat_id = $2`, b.channel, chatID)
		return nil
	}
	if res.StatusCode >= 300 {
		return fmt.Errorf("status %d", res.StatusCode)
	}
	return nil
}

func (s *Service) sendPush(ctx context.Context, userID string, msg Message) {
	rows, err := s.pool.Query(ctx, `SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1`, userID)
	if err != nil {
		return
	}
	type sub struct {
		id                   int64
		endpoint, key, authK string
	}
	var subs []sub
	for rows.Next() {
		var x sub
		if rows.Scan(&x.id, &x.endpoint, &x.key, &x.authK) == nil {
			subs = append(subs, x)
		}
	}
	rows.Close()
	payload, _ := json.Marshal(map[string]string{"title": msg.Title, "body": msg.Body, "url": msg.Path})
	for _, x := range subs {
		res, err := webpush.SendNotificationWithContext(ctx, payload, &webpush.Subscription{
			Endpoint: x.endpoint, Keys: webpush.Keys{P256dh: x.key, Auth: x.authK},
		}, &webpush.Options{
			Subscriber: s.cfg.VAPIDSubject, VAPIDPublicKey: s.cfg.VAPIDPublicKey, VAPIDPrivateKey: s.cfg.VAPIDPrivateKey, TTL: 3600, Urgency: webpush.UrgencyNormal,
		})
		if err != nil {
			log.Printf("notify: push: %v", err)
			continue
		}
		_ = res.Body.Close()
		if res.StatusCode == http.StatusGone || res.StatusCode == http.StatusNotFound {
			_, _ = s.pool.Exec(ctx, `DELETE FROM push_subscriptions WHERE id = $1`, x.id)
		}
	}
}

// ---------- bot chats ----------

type update struct {
	UpdateID int64 `json:"update_id"`
	Message  *struct {
		Text string `json:"text"`
		Chat struct {
			ID int64 `json:"id"`
		} `json:"chat"`
	} `json:"message"`
}

// PollBots long-polls every configured bot until ctx ends.
func (s *Service) PollBots(ctx context.Context) {
	for _, b := range s.bots {
		go s.pollBot(ctx, b)
	}
}

func (s *Service) pollBot(ctx context.Context, b bot) {
	for ctx.Err() == nil {
		if err := s.pollOnce(ctx, b); err != nil && ctx.Err() == nil {
			log.Printf("notify: %s updates: %v", b.channel, err)
			select {
			case <-ctx.Done():
			case <-time.After(10 * time.Second):
			}
		}
	}
}

func (s *Service) pollOnce(ctx context.Context, b bot) error {
	var offset int64
	_ = s.pool.QueryRow(ctx, `SELECT next_offset FROM notify_bot_state WHERE channel = $1`, b.channel).Scan(&offset)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("%s/getUpdates?timeout=25&offset=%d", b.base, offset), nil)
	if err != nil {
		return err
	}
	res, err := s.client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	var out struct {
		OK     bool     `json:"ok"`
		Result []update `json:"result"`
	}
	if err := json.NewDecoder(res.Body).Decode(&out); err != nil {
		return err
	}
	if !out.OK {
		return fmt.Errorf("getUpdates not ok (status %d)", res.StatusCode)
	}
	for _, u := range out.Result {
		if u.Message != nil {
			s.handleChat(ctx, b, u.Message.Chat.ID, strings.TrimSpace(u.Message.Text))
		}
		if u.UpdateID >= offset {
			offset = u.UpdateID + 1
		}
	}
	_, err = s.pool.Exec(ctx, `INSERT INTO notify_bot_state (channel, next_offset) VALUES ($1, $2)
		ON CONFLICT (channel) DO UPDATE SET next_offset = EXCLUDED.next_offset`, b.channel, offset)
	return err
}

// HandleChat answers one bot message: "/start <code>" links the chat,
// "/stop" unlinks it.
func (s *Service) HandleChat(ctx context.Context, channel string, chatID int64, text string) {
	if b, ok := s.bots[channel]; ok {
		s.handleChat(ctx, b, chatID, text)
	}
}

func (s *Service) handleChat(ctx context.Context, b bot, chatID int64, text string) {
	reply := func(t string) { _ = s.sendBot(ctx, b, chatID, t) }
	switch {
	case strings.HasPrefix(text, "/start"):
		code := strings.TrimSpace(strings.TrimPrefix(text, "/start"))
		if code == "" {
			reply("سلام! برای وصل شدن، از توی بازی برو به «خبرها» و دکمه‌ی وصل کردن رو بزن.\n" + s.cfg.PublicAppURL + "/play/notifications")
			return
		}
		var userID, username string
		err := s.pool.QueryRow(ctx, `DELETE FROM notify_link_codes c USING users u
			WHERE c.code = $1 AND c.channel = $2 AND c.expires_at > now() AND u.id = c.user_id
			RETURNING c.user_id::text, u.username::text`, code, b.channel).Scan(&userID, &username)
		if err != nil {
			reply("این کد یا اشتباهه یا تاریخش گذشته. از توی بازی یه کد تازه بگیر.")
			return
		}
		tx, err := s.pool.Begin(ctx)
		if err != nil {
			return
		}
		defer tx.Rollback(ctx) //nolint:errcheck
		// A chat belongs to one player; linking it again moves it.
		if _, err := tx.Exec(ctx, `DELETE FROM notify_links WHERE channel = $1 AND chat_id = $2`, b.channel, chatID); err != nil {
			return
		}
		if _, err := tx.Exec(ctx, `INSERT INTO notify_links (user_id, channel, chat_id) VALUES ($1, $2, $3)
			ON CONFLICT (user_id, channel) DO UPDATE SET chat_id = EXCLUDED.chat_id, linked_at = now()`, userID, b.channel, chatID); err != nil {
			return
		}
		if tx.Commit(ctx) == nil {
			reply(fmt.Sprintf("وصل شدی %s! 🐧\nاز این به بعد هر وقت ساختت تموم بشه، بهت دستبرد بزنن یا حریف امشبت معلوم بشه، همین‌جا خبرت می‌کنم.\nبرای قطع کردن بنویس /stop", username))
		}
	case text == "/stop":
		tag, err := s.pool.Exec(ctx, `DELETE FROM notify_links WHERE channel = $1 AND chat_id = $2`, b.channel, chatID)
		if err == nil && tag.RowsAffected() > 0 {
			reply("قطع شد. دیگه پیامی نمی‌فرستم. هر وقت خواستی از توی بازی دوباره وصل شو.")
		} else {
			reply("این چت به هیچ حسابی وصل نیست.")
		}
	default:
		reply("من فقط خبرهای بازی رو می‌فرستم. برای بازی کردن برو به " + s.cfg.PublicAppURL + "/play")
	}
}
