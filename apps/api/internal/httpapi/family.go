package httpapi

import (
	"context"
	"errors"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	"pengu/internal/family"
	"pengu/internal/social"
)

// Family error codes.
const (
	CodeNotInFamily      = "NOT_IN_FAMILY"
	CodeAlreadyInFamily  = "ALREADY_IN_FAMILY"
	CodeNameTaken        = "NAME_TAKEN"
	CodeLevelTooLow      = "LEVEL_TOO_LOW"
	CodeFamilyFull       = "FAMILY_FULL"
	CodeWrongDistrict    = "WRONG_DISTRICT"
	CodeNotAllowed       = "NOT_ALLOWED"
	CodeBossMustHandOver = "BOSS_MUST_HAND_OVER"
	CodeNoBuild          = "NO_BUILD"
	CodeAlreadyAsked     = "ALREADY_ASKED"
	CodeAlreadyHelped    = "ALREADY_HELPED"
	CodeLeaveFamilyFirst = "LEAVE_FAMILY_FIRST"
)

// writeFamilyError maps family errors to the contract.
func writeFamilyError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, family.ErrNotInFamily):
		writeError(w, http.StatusConflict, CodeNotInFamily, "you are not in a family")
	case errors.Is(err, family.ErrAlreadyIn):
		writeError(w, http.StatusConflict, CodeAlreadyInFamily, "you are already in a family")
	case errors.Is(err, family.ErrNameTaken):
		writeError(w, http.StatusConflict, CodeNameTaken, "that name or tag is taken")
	case errors.Is(err, family.ErrBadName):
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "name 3-24 characters, tag 2-4 letters or digits, motto up to 120")
	case errors.Is(err, family.ErrLevelTooLow):
		writeError(w, http.StatusForbidden, CodeLevelTooLow, "reach level 3 to found a family")
	case errors.Is(err, family.ErrFull):
		writeError(w, http.StatusConflict, CodeFamilyFull, "the family is full")
	case errors.Is(err, family.ErrWrongDistrict):
		writeError(w, http.StatusConflict, CodeWrongDistrict, "this family is in another district")
	case errors.Is(err, family.ErrNotFound), errors.Is(err, family.ErrNoRequest):
		writeError(w, http.StatusNotFound, CodeNotFound, "not found")
	case errors.Is(err, family.ErrNotAllowed), errors.Is(err, family.ErrTooManyUnderbosses), errors.Is(err, family.ErrOwnRequest):
		writeError(w, http.StatusForbidden, CodeNotAllowed, "not allowed")
	case errors.Is(err, family.ErrBossMustHandOver):
		writeError(w, http.StatusConflict, CodeBossMustHandOver, "make someone else boss before leaving")
	case errors.Is(err, family.ErrNoBuild):
		writeError(w, http.StatusConflict, CodeNoBuild, "nothing is being built")
	case errors.Is(err, family.ErrAlreadyAsked):
		writeError(w, http.StatusConflict, CodeAlreadyAsked, "help already asked for this build")
	case errors.Is(err, family.ErrAlreadyHelped), errors.Is(err, family.ErrHelpDone):
		writeError(w, http.StatusConflict, CodeAlreadyHelped, "already helped")
	case errors.Is(err, social.ErrEmptyBody), errors.Is(err, social.ErrBodyTooLong):
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "message must be 1-500 characters")
	default:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
	}
}

func (s *Server) familyLimited(w http.ResponseWriter, userID string) bool {
	if !s.hideoutActionLimiter.Allow(userID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return true
	}
	return false
}

// GET /family
func (s *Server) handleMyFamily(w http.ResponseWriter, r *http.Request) {
	m, err := s.family.Mine(r.Context(), UserFromContext(r.Context()).ID)
	if err != nil {
		writeFamilyError(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, m)
}

// GET /families?q=&district=
func (s *Server) handleListFamilies(w http.ResponseWriter, r *http.Request) {
	district, _ := strconv.Atoi(r.URL.Query().Get("district"))
	list, err := s.family.List(r.Context(), UserFromContext(r.Context()).ID, district, r.URL.Query().Get("q"))
	if err != nil {
		writeFamilyError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"families": list})
}

// GET /families/top
func (s *Server) handleTopFamilies(w http.ResponseWriter, r *http.Request) {
	list, err := s.family.Top(r.Context(), 50)
	if err != nil {
		writeFamilyError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"families": list})
}

type createFamilyRequest struct {
	Name  string `json:"name"`
	Tag   string `json:"tag"`
	Motto string `json:"motto"`
	Open  *bool  `json:"open"`
}

// POST /families
func (s *Server) handleCreateFamily(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if s.familyLimited(w, user.ID) {
		return
	}
	var req createFamilyRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	open := req.Open == nil || *req.Open
	m, err := s.family.Create(r.Context(), user.ID, req.Name, req.Tag, req.Motto, open)
	if err != nil {
		writeFamilyError(w, err)
		return
	}
	s.onGameEvent(r.Context(), user.ID, "family_joined")
	writeJSON(w, http.StatusCreated, m)
}

// POST /families/{id}/join
func (s *Server) handleJoinFamily(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if s.familyLimited(w, user.ID) {
		return
	}
	joined, err := s.family.Join(r.Context(), user.ID, chi.URLParam(r, "id"))
	if err != nil {
		writeFamilyError(w, err)
		return
	}
	if joined {
		s.onGameEvent(r.Context(), user.ID, "family_joined")
	}
	writeJSON(w, http.StatusOK, map[string]any{"joined": joined, "requested": !joined})
}

// DELETE /families/{id}/join (withdraw a request)
func (s *Server) handleCancelFamilyRequest(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if err := s.family.CancelRequest(r.Context(), user.ID, chi.URLParam(r, "id")); err != nil {
		writeFamilyError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// POST /family/requests/{username}/accept|decline
func (s *Server) handleAnswerFamilyRequest(accept bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user := UserFromContext(r.Context())
		if s.familyLimited(w, user.ID) {
			return
		}
		name := chi.URLParam(r, "username")
		if err := s.family.Answer(r.Context(), user.ID, name, accept); err != nil {
			writeFamilyError(w, err)
			return
		}
		if accept {
			if u, err := s.store.GetUserByUsername(r.Context(), name); err == nil {
				s.onGameEvent(r.Context(), u.ID, "family_joined")
			}
		}
		s.handleMyFamily(w, r)
	}
}

// POST /family/leave
func (s *Server) handleLeaveFamily(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if s.familyLimited(w, user.ID) {
		return
	}
	if err := s.family.Leave(r.Context(), user.ID); err != nil {
		writeFamilyError(w, err)
		return
	}
	s.handleMyFamily(w, r)
}

type familyRoleRequest struct {
	Role string `json:"role"`
}

// POST /family/members/{username}/role
func (s *Server) handleFamilyRole(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if s.familyLimited(w, user.ID) {
		return
	}
	var req familyRoleRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if err := s.family.SetRole(r.Context(), user.ID, chi.URLParam(r, "username"), req.Role); err != nil {
		writeFamilyError(w, err)
		return
	}
	s.handleMyFamily(w, r)
}

// POST /family/members/{username}/kick
func (s *Server) handleFamilyKick(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if s.familyLimited(w, user.ID) {
		return
	}
	if err := s.family.Kick(r.Context(), user.ID, chi.URLParam(r, "username")); err != nil {
		writeFamilyError(w, err)
		return
	}
	s.handleMyFamily(w, r)
}

type familySettingsRequest struct {
	Open  bool   `json:"open"`
	Motto string `json:"motto"`
}

// PUT /family/settings
func (s *Server) handleFamilySettings(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if s.familyLimited(w, user.ID) {
		return
	}
	var req familySettingsRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if err := s.family.Settings(r.Context(), user.ID, req.Open, req.Motto); err != nil {
		writeFamilyError(w, err)
		return
	}
	s.handleMyFamily(w, r)
}

// GET /family/chat?after=
func (s *Server) handleFamilyChat(w http.ResponseWriter, r *http.Request) {
	after, _ := strconv.ParseInt(r.URL.Query().Get("after"), 10, 64)
	msgs, err := s.family.Chat(r.Context(), UserFromContext(r.Context()).ID, after)
	if err != nil {
		writeFamilyError(w, err)
		return
	}
	names := make([]string, 0, len(msgs))
	for _, m := range msgs {
		names = append(names, m.From)
	}
	writeJSON(w, http.StatusOK, map[string]any{"messages": msgs, "looks": s.chatLooks(r.Context(), names)})
}

type familyPostRequest struct {
	Body string `json:"body"`
}

// POST /family/chat
func (s *Server) handleFamilyPost(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.messageLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many messages, slow down")
		return
	}
	if s.mutedOut(w, r.Context(), user.ID) {
		return
	}
	var req familyPostRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	m, err := s.family.Post(r.Context(), user.ID, req.Body)
	if err != nil {
		writeFamilyError(w, err)
		return
	}
	s.onGameEvent(r.Context(), user.ID, eventMessageSent)
	writeJSON(w, http.StatusCreated, m)
}

// POST /family/help (ask for the running build)
func (s *Server) handleAskFamilyHelp(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if s.familyLimited(w, user.ID) {
		return
	}
	if err := s.family.AskHelp(r.Context(), user.ID); err != nil {
		writeFamilyError(w, err)
		return
	}
	s.handleMyFamily(w, r)
}

// POST /family/help/{id}
func (s *Server) handleGiveFamilyHelp(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if s.familyLimited(w, user.ID) {
		return
	}
	res, err := s.family.Help(r.Context(), user.ID, chi.URLParam(r, "id"))
	if err != nil {
		writeFamilyError(w, err)
		return
	}
	s.onGameEvent(r.Context(), user.ID, "family_helped")
	writeJSON(w, http.StatusOK, res)
}

// familyTodo lists open help requests on the "what now?" list.
func (s *Server) familyTodo(ctx context.Context, userID string) []todoItem {
	n, err := s.family.OpenHelpCount(ctx, userID)
	if err != nil || n == 0 {
		return nil
	}
	return []todoItem{{Key: todoFamilyHelp, Href: "/family", Count: n, rank: 38}}
}

// mountFamilyRoutes adds the family API under /api/v1.
func (s *Server) mountFamilyRoutes(r chi.Router) {
	r.Group(func(r chi.Router) {
		r.Use(s.requireAuth)
		r.Get("/family", s.handleMyFamily)
		r.Post("/family/leave", s.handleLeaveFamily)
		r.Put("/family/settings", s.handleFamilySettings)
		r.Post("/family/requests/{username}/accept", s.handleAnswerFamilyRequest(true))
		r.Post("/family/requests/{username}/decline", s.handleAnswerFamilyRequest(false))
		r.Post("/family/members/{username}/role", s.handleFamilyRole)
		r.Post("/family/members/{username}/kick", s.handleFamilyKick)
		r.Get("/family/chat", s.handleFamilyChat)
		r.Post("/family/chat", s.handleFamilyPost)
		r.Post("/family/help", s.handleAskFamilyHelp)
		r.Post("/family/help/{id}", s.handleGiveFamilyHelp)
		r.Post("/family/pacts/{id}/accept", s.handlePact(true))
		r.Delete("/family/pacts/{id}", s.handlePact(false))
		r.Get("/family/blocks", s.handleFamilyBlocks)
		r.Post("/family/blocks/claim", s.handleClaimBlocks)
		r.Post("/families/{id}/pact", s.handleProposePact)
		r.Get("/families", s.handleListFamilies)
		r.Get("/families/top", s.handleTopFamilies)
		r.Post("/families", s.handleCreateFamily)
		r.Post("/families/{id}/join", s.handleJoinFamily)
		r.Delete("/families/{id}/join", s.handleCancelFamilyRequest)
		r.Get("/friends", s.handleFriends)
		r.Put("/friends/{username}", s.handleFollow)
		r.Delete("/friends/{username}", s.handleUnfollow)
		r.Get("/players/{username}", s.handlePlayer)
	})
}

// Pacts and blocks.

// CodePactExists, CodeTooManyPacts, CodeNoBlocks, CodeBlocksClaimed and
// CodeAllied are the error codes of pacts, blocks and allied raids.
const (
	CodePactExists    = "PACT_EXISTS"
	CodeTooManyPacts  = "TOO_MANY_PACTS"
	CodeNoBlocks      = "NO_BLOCKS"
	CodeBlocksClaimed = "ALREADY_CLAIMED"
	CodeAllied        = "ALLIED_FAMILY"
)

func writePactError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, family.ErrPactSelf):
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "that is your own family")
	case errors.Is(err, family.ErrPactExists):
		writeError(w, http.StatusConflict, CodePactExists, "a pact or request already exists")
	case errors.Is(err, family.ErrTooManyPact):
		writeError(w, http.StatusConflict, CodeTooManyPacts, "too many pacts")
	case errors.Is(err, family.ErrNoBlocks):
		writeError(w, http.StatusConflict, CodeNoBlocks, "your family holds no blocks this week")
	case errors.Is(err, family.ErrBlocksClaimed):
		writeError(w, http.StatusConflict, CodeBlocksClaimed, "already collected today")
	default:
		writeFamilyError(w, err)
	}
}

// POST /families/{id}/pact
func (s *Server) handleProposePact(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if s.familyLimited(w, user.ID) {
		return
	}
	id := chi.URLParam(r, "id")
	if !isUUID(id) {
		writeError(w, http.StatusNotFound, CodeNotFound, "not found")
		return
	}
	if err := s.family.ProposePact(r.Context(), user.ID, id); err != nil {
		writePactError(w, err)
		return
	}
	s.handleMyFamily(w, r)
}

// POST /family/pacts/{id}/accept and DELETE /family/pacts/{id}
func (s *Server) handlePact(accept bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user := UserFromContext(r.Context())
		if s.familyLimited(w, user.ID) {
			return
		}
		id := chi.URLParam(r, "id")
		if !isUUID(id) {
			writeError(w, http.StatusNotFound, CodeNotFound, "not found")
			return
		}
		var err error
		if accept {
			err = s.family.AcceptPact(r.Context(), user.ID, id)
		} else {
			err = s.family.EndPact(r.Context(), user.ID, id)
		}
		if err != nil {
			writePactError(w, err)
			return
		}
		s.handleMyFamily(w, r)
	}
}

// GET /family/blocks
func (s *Server) handleFamilyBlocks(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	b, err := s.family.DistrictBlocksOf(r.Context(), user.ID)
	if err != nil {
		writePactError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, b)
}

// POST /family/blocks/claim
func (s *Server) handleClaimBlocks(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if s.familyLimited(w, user.ID) {
		return
	}
	fish, err := s.family.ClaimBlocks(r.Context(), user.ID)
	if err != nil {
		writePactError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"fish": fish})
}

func (s *Server) blockTodo(ctx context.Context, userID string) []todoItem {
	b, err := s.family.DistrictBlocksOf(ctx, userID)
	if err != nil || b.Held == 0 || b.ClaimedDay {
		return nil
	}
	return []todoItem{{Key: todoBlocks, Href: "/play/family", Count: b.Held * b.FishPer, rank: 60}}
}
