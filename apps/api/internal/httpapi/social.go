package httpapi

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	"pengu/internal/social"
)

func (s *Server) writeSocialError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, social.ErrEmptyBody), errors.Is(err, social.ErrBodyTooLong), errors.Is(err, social.ErrSelf):
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, err.Error())
	case errors.Is(err, social.ErrUnknownPlayer):
		writeError(w, http.StatusNotFound, CodeNotFound, "no such player")
	case errors.Is(err, social.ErrBlocked):
		writeError(w, http.StatusForbidden, CodeForbidden, err.Error())
	case errors.Is(err, social.ErrNoDistrict):
		writeError(w, http.StatusConflict, CodeConflict, "open your hideout first")
	default:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
	}
}

func queryInt64(r *http.Request, key string) int64 {
	n, _ := strconv.ParseInt(r.URL.Query().Get(key), 10, 64)
	if n < 0 {
		return 0
	}
	return n
}

// handleConversations implements GET /api/v1/messages.
func (s *Server) handleConversations(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	convs, err := s.social.Conversations(r.Context(), user.ID)
	if err != nil {
		s.writeSocialError(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{"conversations": convs})
}

// handleThread implements GET /api/v1/messages/{username}?before=.
func (s *Server) handleThread(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	msgs, err := s.social.Thread(r.Context(), user.ID, user.Username, chi.URLParam(r, "username"), queryInt64(r, "before"))
	if err != nil {
		s.writeSocialError(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{"messages": msgs})
}

type messageRequest struct {
	Body string `json:"body"`
}

// handleSendMessage implements POST /api/v1/messages/{username}.
func (s *Server) handleSendMessage(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.messageLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many messages, slow down")
		return
	}
	if s.mutedOut(w, r.Context(), user.ID) {
		return
	}
	var req messageRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	m, err := s.social.SendDM(r.Context(), user.ID, user.Username, chi.URLParam(r, "username"), req.Body)
	if err != nil {
		s.writeSocialError(w, err)
		return
	}
	s.onGameEvent(r.Context(), user.ID, eventMessageSent)
	writeJSON(w, http.StatusCreated, m)
}

// handleDistrictRoom implements GET /api/v1/district-chat?after=.
func (s *Server) handleDistrictRoom(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if err := s.hideout.Ensure(r.Context(), user.ID); err != nil {
		s.writeSocialError(w, err)
		return
	}
	district, msgs, err := s.social.DistrictRoom(r.Context(), user.ID, queryInt64(r, "after"))
	if err != nil {
		s.writeSocialError(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	names := make([]string, 0, len(msgs))
	for _, m := range msgs {
		names = append(names, m.From)
	}
	writeJSON(w, http.StatusOK, map[string]any{"districtId": district, "messages": msgs, "looks": s.chatLooks(r.Context(), names)})
}

// handlePostDistrictRoom implements POST /api/v1/district-chat.
func (s *Server) handlePostDistrictRoom(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.messageLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many messages, slow down")
		return
	}
	if s.mutedOut(w, r.Context(), user.ID) {
		return
	}
	var req messageRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if err := s.hideout.Ensure(r.Context(), user.ID); err != nil {
		s.writeSocialError(w, err)
		return
	}
	m, err := s.social.PostDistrict(r.Context(), user.ID, user.Username, req.Body)
	if err != nil {
		s.writeSocialError(w, err)
		return
	}
	s.onGameEvent(r.Context(), user.ID, eventMessageSent)
	writeJSON(w, http.StatusCreated, m)
}

// handleBlock implements PUT/DELETE /api/v1/blocks/{username}.
func (s *Server) handleBlock(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if err := s.social.SetBlocked(r.Context(), user.ID, chi.URLParam(r, "username"), r.Method == http.MethodPut); err != nil {
		s.writeSocialError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// handleNotifications implements GET /api/v1/notifications.
func (s *Server) handleNotifications(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	list, err := s.social.Notifications(r.Context(), user.ID)
	if err != nil {
		s.writeSocialError(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{"notifications": list})
}

// handleReadNotifications implements POST /api/v1/notifications/read.
func (s *Server) handleReadNotifications(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if err := s.social.MarkNotificationsRead(r.Context(), user.ID); err != nil {
		s.writeSocialError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// handleUnread implements GET /api/v1/unread: badge counts for the nav.
// Clients poll it (every ~30s); both counts hit partial indexes.
func (s *Server) handleUnread(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	msgs, notes, err := s.social.Unread(r.Context(), user.ID)
	if err != nil {
		s.writeSocialError(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]int{"messages": msgs, "notifications": notes})
}
