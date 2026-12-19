package httpapi

import (
	"errors"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	"pengu/internal/notify"
)

// Outside notifications: link a Telegram or Bale chat, subscribe a browser
// for push, and the player's mute / quiet-hours switches.

type notifyChannelDTO struct {
	Available bool   `json:"available"`
	Linked    bool   `json:"linked"`
	BotName   string `json:"botName"`
}

func (s *Server) notifySettings(r *http.Request, userID string) map[string]any {
	ctx := r.Context()
	linked := map[string]bool{}
	rows, err := s.store.Pool().Query(ctx, `SELECT channel FROM notify_links WHERE user_id = $1`, userID)
	if err == nil {
		for rows.Next() {
			var c string
			if rows.Scan(&c) == nil {
				linked[c] = true
			}
		}
		rows.Close()
	}
	muted, quiet := false, true
	_ = s.store.Pool().QueryRow(ctx, `SELECT muted, quiet FROM notify_prefs WHERE user_id = $1`, userID).Scan(&muted, &quiet)
	var subs int
	_ = s.store.Pool().QueryRow(ctx, `SELECT count(*) FROM push_subscriptions WHERE user_id = $1`, userID).Scan(&subs)
	ch := map[string]notifyChannelDTO{}
	for _, c := range []string{notify.Telegram, notify.Bale} {
		name := s.notify.BotName(c)
		ch[c] = notifyChannelDTO{Available: name != "", Linked: linked[c], BotName: name}
	}
	pub := ""
	if s.notify.PushEnabled() {
		pub = s.cfg.VAPIDPublicKey
	}
	return map[string]any{
		"channels": ch,
		"push":     map[string]any{"available": pub != "", "publicKey": pub, "devices": subs},
		"muted":    muted,
		"quiet":    quiet,
	}
}

// GET /notify
func (s *Server) handleNotifySettings(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, s.notifySettings(r, user.ID))
}

// PUT /notify {muted, quiet}
func (s *Server) handlePutNotifySettings(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	var body struct {
		Muted bool `json:"muted"`
		Quiet bool `json:"quiet"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	if _, err := s.store.Pool().Exec(r.Context(), `INSERT INTO notify_prefs (user_id, muted, quiet) VALUES ($1, $2, $3)
		ON CONFLICT (user_id) DO UPDATE SET muted = EXCLUDED.muted, quiet = EXCLUDED.quiet`, user.ID, body.Muted, body.Quiet); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, s.notifySettings(r, user.ID))
}

// POST /notify/link/{channel}: a one-time code and the bot link to open.
func (s *Server) handleNotifyLink(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	code, url, err := s.notify.LinkCode(r.Context(), user.ID, chi.URLParam(r, "channel"))
	if errors.Is(err, notify.ErrUnknownChannel) {
		writeError(w, http.StatusNotFound, CodeNotFound, "this channel is not available")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"code": code, "url": url})
}

// DELETE /notify/link/{channel}
func (s *Server) handleNotifyUnlink(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if _, err := s.store.Pool().Exec(r.Context(), `DELETE FROM notify_links WHERE user_id = $1 AND channel = $2`,
		user.ID, chi.URLParam(r, "channel")); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type pushSubBody struct {
	Endpoint string `json:"endpoint"`
	Keys     struct {
		P256dh string `json:"p256dh"`
		Auth   string `json:"auth"`
	} `json:"keys"`
}

// POST /notify/push: save this browser's push subscription.
func (s *Server) handlePushSubscribe(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.notify.PushEnabled() {
		writeError(w, http.StatusNotFound, CodeNotFound, "push is not available")
		return
	}
	var b pushSubBody
	if !decodeJSON(w, r, &b) {
		return
	}
	if !strings.HasPrefix(b.Endpoint, "https://") || len(b.Endpoint) > 1000 || b.Keys.P256dh == "" || len(b.Keys.P256dh) > 200 ||
		b.Keys.Auth == "" || len(b.Keys.Auth) > 100 {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "invalid subscription")
		return
	}
	var n int
	_ = s.store.Pool().QueryRow(r.Context(), `SELECT count(*) FROM push_subscriptions WHERE user_id = $1`, user.ID).Scan(&n)
	if n >= 10 {
		// Keep the newest few devices.
		_, _ = s.store.Pool().Exec(r.Context(), `DELETE FROM push_subscriptions WHERE id IN (
			SELECT id FROM push_subscriptions WHERE user_id = $1 ORDER BY created_at LIMIT $2)`, user.ID, n-9)
	}
	if _, err := s.store.Pool().Exec(r.Context(), `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4)
		ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
		user.ID, b.Endpoint, b.Keys.P256dh, b.Keys.Auth); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// DELETE /notify/push {endpoint}
func (s *Server) handlePushUnsubscribe(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	var b pushSubBody
	if !decodeJSON(w, r, &b) {
		return
	}
	if _, err := s.store.Pool().Exec(r.Context(), `DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2`, user.ID, b.Endpoint); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) mountNotifyRoutes(r chi.Router) {
	r.Route("/notify", func(r chi.Router) {
		r.Use(s.requireAuth)
		r.Get("/", s.handleNotifySettings)
		r.Put("/", s.handlePutNotifySettings)
		r.Post("/link/{channel}", s.handleNotifyLink)
		r.Delete("/link/{channel}", s.handleNotifyUnlink)
		r.Post("/push", s.handlePushSubscribe)
		r.Delete("/push", s.handlePushUnsubscribe)
	})
}
