package httpapi

import (
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"math/rand"
	"net/http"
	"time"

	"pengu/internal/ledger"
	"pengu/internal/store"
)

// catalogSize is the number of items in the daily market rotation.
const catalogSize = 6

// dailyCatalog deterministically selects n items from the active catalog
// for a game-date string: same date -> same catalog for everyone, all day.
func dailyCatalog(items []store.Item, day string, n int) []store.Item {
	sum := sha256.Sum256([]byte("pengu-market:" + day))
	seed := int64(binary.BigEndian.Uint64(sum[:8]))
	rng := rand.New(rand.NewSource(seed))

	out := make([]store.Item, len(items))
	copy(out, items)
	rng.Shuffle(len(out), func(i, j int) { out[i], out[j] = out[j], out[i] })
	if len(out) > n {
		out = out[:n]
	}
	return out
}

// gameToday returns the current date in the game timezone.
func (s *Server) gameToday() time.Time {
	return time.Now().In(s.gameTimezone())
}

type comparisonDTO struct {
	Power   int `json:"power"`
	Guard   int `json:"guard"`
	Speed   int `json:"speed"`
	Tactics int `json:"tactics"`
}

// marketItemDTO matches MarketItem in the contract: InventoryItem fields
// plus price/currency and an optional comparison vs the equipped item.
// `id` duplicates the catalog item id until the item is owned (the
// contract requires a uuid; unowned catalog items have no inventory id).
type marketItemDTO struct {
	ID         string         `json:"id"`
	ItemID     string         `json:"itemId"`
	Name       string         `json:"name"`
	Slot       string         `json:"slot"`
	Rarity     string         `json:"rarity"`
	AssetURL   *string        `json:"assetUrl"`
	Stats      itemStatsDTO   `json:"stats"`
	Effect     *string        `json:"effect"`
	Equipped   bool           `json:"equipped"`
	Price      int            `json:"price"`
	Currency   string         `json:"currency"`
	Comparison *comparisonDTO `json:"comparison"`
}

func toMarketItemDTO(it store.Item, equippedInSlot *store.Item) marketItemDTO {
	dto := marketItemDTO{
		ID:       it.ID,
		ItemID:   it.ID,
		Name:     it.Name,
		Slot:     it.Slot,
		Rarity:   it.Rarity,
		AssetURL: it.AssetURL,
		Stats: itemStatsDTO{
			Power:   it.BasePower,
			Guard:   it.BaseGuard,
			Speed:   it.BaseSpeed,
			Tactics: it.BaseTactics,
		},
		Effect:   it.Effect,
		Equipped: equippedInSlot != nil && equippedInSlot.ID == it.ID,
	}
	// Display currency: cash when the item is cash-purchasable, else voucher.
	if it.PriceCash > 0 {
		dto.Price = it.PriceCash
		dto.Currency = ledger.CurrencyCash
	} else {
		dto.Price = it.PriceVoucher
		dto.Currency = ledger.CurrencyVoucher
	}
	if equippedInSlot != nil {
		dto.Comparison = &comparisonDTO{
			Power:   it.BasePower - equippedInSlot.BasePower,
			Guard:   it.BaseGuard - equippedInSlot.BaseGuard,
			Speed:   it.BaseSpeed - equippedInSlot.BaseSpeed,
			Tactics: it.BaseTactics - equippedInSlot.BaseTactics,
		}
	}
	return dto
}

// equippedBySlot maps each loadout slot to the equipped catalog item.
func (s *Server) equippedItemsBySlot(r *http.Request, userID string) (map[string]store.Item, error) {
	loadout, err := s.store.GetLoadout(r.Context(), userID)
	if err != nil {
		// No loadout row (pre-Phase-5 user): nothing equipped.
		return map[string]store.Item{}, nil
	}
	inventory, err := s.store.ListInventory(r.Context(), userID)
	if err != nil {
		return nil, err
	}
	byItemID := map[string]store.Item{}
	for _, row := range inventory {
		byItemID[row.Item.ID] = row.Item
	}
	out := map[string]store.Item{}
	for slot, itemID := range map[string]*string{
		store.SlotHead:   loadout.HeadItemID,
		store.SlotBody:   loadout.BodyItemID,
		store.SlotGadget: loadout.GadgetItemID,
		store.SlotTactic: loadout.TacticItemID,
	} {
		if itemID != nil {
			if it, ok := byItemID[*itemID]; ok {
				out[slot] = it
			}
		}
	}
	return out, nil
}

// handleMarketCatalog implements GET /api/v1/market/catalog.
func (s *Server) handleMarketCatalog(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())

	all, err := s.store.ListActiveItems(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	equipped, err := s.equippedItemsBySlot(r, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	now := s.gameToday()
	catalog := dailyCatalog(all, now.Format("2006-01-02"), catalogSize)

	items := make([]marketItemDTO, 0, len(catalog))
	for _, it := range catalog {
		var equippedInSlot *store.Item
		if eq, ok := equipped[it.Slot]; ok {
			eq := eq
			equippedInSlot = &eq
		}
		items = append(items, toMarketItemDTO(it, equippedInSlot))
	}

	loc := s.gameTimezone()
	local := now
	nextMidnight := time.Date(local.Year(), local.Month(), local.Day()+1, 0, 0, 0, 0, loc)
	writeJSON(w, http.StatusOK, map[string]any{
		"refreshesAt": nextMidnight,
		"items":       items,
	})
}

type purchaseRequest struct {
	ItemID   string `json:"itemId"`
	Currency string `json:"currency"`
}

type balancesDTO struct {
	CashCoins         int64 `json:"cashCoins"`
	VoucherCoins      int64 `json:"voucherCoins"`
	ReservedCashCoins int64 `json:"reservedCashCoins"`
}

type purchaseResponse struct {
	Item     marketItemDTO `json:"item"`
	Balances balancesDTO   `json:"balances"`
}

// handleMarketPurchase implements POST /api/v1/market/purchase.
func (s *Server) handleMarketPurchase(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	ctx := r.Context()

	idemKey, ok := requireIdempotencyKey(w, r)
	if !ok {
		return
	}
	var req purchaseRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if !isUUID(req.ItemID) {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "itemId must be a catalog item UUID")
		return
	}
	if req.Currency != ledger.CurrencyCash && req.Currency != ledger.CurrencyVoucher {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "currency must be CASH_COINS or VOUCHER_COINS")
		return
	}

	// The item must be in TODAY's deterministic catalog.
	all, err := s.store.ListActiveItems(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	catalog := dailyCatalog(all, s.gameToday().Format("2006-01-02"), catalogSize)
	var item *store.Item
	for i := range catalog {
		if catalog[i].ID == req.ItemID {
			item = &catalog[i]
			break
		}
	}
	if item == nil {
		writeError(w, http.StatusConflict, CodeItemNotInCatalog, "item is not in today's catalog")
		return
	}

	// Per-currency eligibility: a price of 0 means the item cannot be
	// bought with that currency.
	var price int64
	if req.Currency == ledger.CurrencyCash {
		price = int64(item.PriceCash)
	} else {
		price = int64(item.PriceVoucher)
	}
	if price <= 0 {
		writeError(w, http.StatusBadRequest, CodeInvalidRequest, "item cannot be purchased with "+req.Currency)
		return
	}

	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	defer tx.Rollback(ctx) //nolint:errcheck // no-op after Commit

	acct, err := s.ledger.EnsureUserAccount(ctx, tx, user.ID, req.Currency)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	sink, err := ledger.SystemSink(req.Currency)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	// Debit first: the idempotency key makes replays free, and the balance
	// guard enforces funds atomically with the debit.
	txn, err := s.ledger.Post(ctx, tx, idemKey, "market_purchase",
		map[string]any{"itemId": item.ID, "currency": req.Currency},
		[]ledger.Entry{
			{AccountID: acct, Amount: -price},
			{AccountID: sink, Amount: price},
		},
	)
	if errors.Is(err, ledger.ErrInsufficientFunds) {
		writeError(w, http.StatusPaymentRequired, CodeInsufficientFunds, "insufficient funds")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	if !txn.Existing {
		// First time this key is used: enforce single ownership and grant.
		owned, err := s.store.InventoryOwned(ctx, tx, user.ID, item.ID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
		if owned {
			writeError(w, http.StatusConflict, CodeAlreadyOwned, "item already owned")
			return
		}
		if _, err := s.store.InsertInventoryItem(ctx, tx, user.ID, item.ID); err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
			return
		}
	}

	if err := tx.Commit(ctx); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	balances, err := s.ledger.Balances(ctx, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}

	dto := toMarketItemDTO(*item, nil)
	dto.Equipped = false
	// Report the real inventory row id once owned.
	if rows, err := s.store.ListInventory(ctx, user.ID); err == nil {
		for _, row := range rows {
			if row.Item.ID == item.ID {
				dto.ID = row.ID
				break
			}
		}
	}
	writeJSON(w, http.StatusOK, purchaseResponse{
		Item: dto,
		Balances: balancesDTO{
			CashCoins:         balances.CashCoins,
			VoucherCoins:      balances.VoucherCoins,
			ReservedCashCoins: balances.ReservedCashCoins,
		},
	})
}
