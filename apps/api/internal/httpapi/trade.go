package httpapi

import (
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"

	"pengu/internal/hideout"
)

// Error codes for the goods market.
const (
	CodeTooManyOffers = "TOO_MANY_OFFERS"
	CodeOfferGone     = "OFFER_GONE"
)

// handleTradeBook implements GET /api/v1/trade?good=ice.
func (s *Server) handleTradeBook(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	good := r.URL.Query().Get("good")
	if good == "" {
		good = hideout.Ice
	}
	b, err := s.hideout.TradeBook(r.Context(), user.ID, good)
	switch {
	case err == nil:
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, http.StatusOK, b)
	case errors.Is(err, hideout.ErrBadOffer):
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "good must be ice, pearls, contraband or arms")
	default:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
	}
}

type createOfferRequest struct {
	Good      string `json:"good"`
	Quantity  int64  `json:"quantity"`
	PriceFish int64  `json:"priceFish"`
}

type buyRequest struct {
	Quantity int64 `json:"quantity"`
}

func (s *Server) writeTradeError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, hideout.ErrBadOffer):
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "invalid offer: district good, quantity 1-100000, price 1-1000 fish")
	case errors.Is(err, hideout.ErrOwnOffer), errors.Is(err, hideout.ErrNotYourOffer):
		writeError(w, http.StatusForbidden, CodeForbidden, err.Error())
	case errors.Is(err, hideout.ErrTooManyOffers):
		writeError(w, http.StatusConflict, CodeTooManyOffers, "you already have 5 open offers")
	case errors.Is(err, hideout.ErrOfferGone):
		writeError(w, http.StatusConflict, CodeOfferGone, "this offer is no longer open")
	case errors.Is(err, hideout.ErrInsufficientStock):
		writeError(w, http.StatusConflict, CodeInsufficientStock, "not enough resources")
	default:
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
	}
}

// handleCreateOffer implements POST /api/v1/trade/offers.
func (s *Server) handleCreateOffer(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.hideoutActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return
	}
	var req createOfferRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	o, err := s.hideout.CreateOffer(r.Context(), user.ID, req.Good, req.Quantity, req.PriceFish)
	if err != nil {
		s.writeTradeError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, o)
}

// handleBuyOffer implements POST /api/v1/trade/offers/{id}/buy.
func (s *Server) handleBuyOffer(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.hideoutActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return
	}
	id := chi.URLParam(r, "id")
	if !isUUID(id) {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "invalid offer id")
		return
	}
	var req buyRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	o, err := s.hideout.Buy(r.Context(), user.ID, id, req.Quantity)
	if err != nil {
		s.writeTradeError(w, err)
		return
	}
	s.onGameEvent(r.Context(), user.ID, eventTraded)
	writeJSON(w, http.StatusOK, o)
}

// handleCancelOffer implements POST /api/v1/trade/offers/{id}/cancel.
func (s *Server) handleCancelOffer(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if !s.hideoutActionLimiter.Allow(user.ID) {
		writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
		return
	}
	id := chi.URLParam(r, "id")
	if !isUUID(id) {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "invalid offer id")
		return
	}
	o, err := s.hideout.CancelOffer(r.Context(), user.ID, id)
	if err != nil {
		s.writeTradeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, o)
}
