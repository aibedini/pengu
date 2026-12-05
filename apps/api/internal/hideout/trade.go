package hideout

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// Trade balance.
const (
	TradeFeePct       = 2 // fish burnt on every sale
	MaxOpenOffers     = 5
	MaxOfferQty       = 100_000
	MaxPricePerUnit   = 1_000
	tradeBookPageSize = 30
)

// Errors returned by the trade operations.
var (
	ErrBadOffer      = errors.New("hideout: offer must name a district good, a quantity and a price")
	ErrTooManyOffers = errors.New("hideout: too many open offers")
	ErrOfferGone     = errors.New("hideout: offer is no longer open")
	ErrOwnOffer      = errors.New("hideout: cannot buy your own offer")
	ErrNotYourOffer  = errors.New("hideout: not your offer")
)

// Offer is one listing on the goods market.
type Offer struct {
	ID        string    `json:"id"`
	Seller    string    `json:"seller"`
	Good      string    `json:"good"`
	QtyTotal  int64     `json:"quantityTotal"`
	QtyLeft   int64     `json:"quantityLeft"`
	PriceFish int64     `json:"priceFish"`
	Status    string    `json:"status"`
	CreatedAt time.Time `json:"createdAt"`
	Mine      bool      `json:"mine"`
}

// Book is the market for one good plus the player's own offers.
type Book struct {
	Good   string  `json:"good"`
	FeePct int     `json:"feePct"`
	Offers []Offer `json:"offers"`
	Mine   []Offer `json:"mine"`
}

func isTradeGood(g string) bool { return g == Ice || g == Pearls || g == Contraband || g == Arms }

// TradeFee is the fish burnt when a sale of `total` fish settles.
func TradeFee(total int64) int64 { return total * TradeFeePct / 100 }

const offerColumns = `o.id, u.username, o.good, o.qty_total, o.qty_left, o.price_fish, o.status, o.created_at, o.seller_id = $1`

func scanOffers(rows pgx.Rows) ([]Offer, error) {
	defer rows.Close()
	out := []Offer{}
	for rows.Next() {
		var o Offer
		if err := rows.Scan(&o.ID, &o.Seller, &o.Good, &o.QtyTotal, &o.QtyLeft, &o.PriceFish, &o.Status, &o.CreatedAt, &o.Mine); err != nil {
			return nil, err
		}
		out = append(out, o)
	}
	return out, rows.Err()
}

// TradeBook lists the cheapest open offers for good and the player's own
// recent offers.
func (s *Service) TradeBook(ctx context.Context, userID, good string) (Book, error) {
	if !isTradeGood(good) {
		return Book{}, ErrBadOffer
	}
	b := Book{Good: good, FeePct: TradeFeePct}
	rows, err := s.pool.Query(ctx, `SELECT `+offerColumns+` FROM trade_offers o JOIN users u ON u.id = o.seller_id
		WHERE o.status = 'OPEN' AND o.good = $2 ORDER BY o.price_fish, o.created_at LIMIT $3`, userID, good, tradeBookPageSize)
	if err != nil {
		return Book{}, fmt.Errorf("hideout: trade book: %w", err)
	}
	if b.Offers, err = scanOffers(rows); err != nil {
		return Book{}, err
	}
	rows, err = s.pool.Query(ctx, `SELECT `+offerColumns+` FROM trade_offers o JOIN users u ON u.id = o.seller_id
		WHERE o.seller_id = $1 AND (o.status = 'OPEN' OR o.closed_at > now() - interval '3 days')
		ORDER BY o.created_at DESC LIMIT 20`, userID)
	if err != nil {
		return Book{}, fmt.Errorf("hideout: my offers: %w", err)
	}
	b.Mine, err = scanOffers(rows)
	return b, err
}

// CreateOffer moves qty of good out of the seller's hideout onto a new offer.
func (s *Service) CreateOffer(ctx context.Context, userID, good string, qty, price int64) (Offer, error) {
	if !isTradeGood(good) || qty <= 0 || qty > MaxOfferQty || price <= 0 || price > MaxPricePerUnit {
		return Offer{}, ErrBadOffer
	}
	now := s.now()
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Offer{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	c, err := s.lockHideoutByUser(ctx, tx, userID, now)
	if err != nil {
		return Offer{}, err
	}
	var open int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM trade_offers WHERE seller_id = $1 AND status = 'OPEN'`, userID).Scan(&open); err != nil {
		return Offer{}, fmt.Errorf("hideout: count offers: %w", err)
	}
	if open >= MaxOpenOffers {
		return Offer{}, ErrTooManyOffers
	}
	if err := s.syncStock(ctx, tx, c, now); err != nil {
		return Offer{}, err
	}
	cost := Cost{good: qty}
	if !CanAfford(c.stock, cost) {
		return Offer{}, ErrInsufficientStock
	}
	c.stock = Pay(c.stock, cost)
	if err := s.persistStock(ctx, tx, c); err != nil {
		return Offer{}, err
	}
	var id string
	if err := tx.QueryRow(ctx,
		`INSERT INTO trade_offers (seller_id, good, qty_total, qty_left, price_fish, created_at)
		 VALUES ($1, $2, $3, $3, $4, $5) RETURNING id`, userID, good, qty, price, now).Scan(&id); err != nil {
		return Offer{}, fmt.Errorf("hideout: create offer: %w", err)
	}
	o, err := s.offer(ctx, tx, userID, id)
	if err != nil {
		return Offer{}, err
	}
	return o, tx.Commit(ctx)
}

func (s *Service) offer(ctx context.Context, tx pgx.Tx, userID, id string) (Offer, error) {
	rows, err := tx.Query(ctx, `SELECT `+offerColumns+` FROM trade_offers o JOIN users u ON u.id = o.seller_id WHERE o.id = $2`, userID, id)
	if err != nil {
		return Offer{}, fmt.Errorf("hideout: offer: %w", err)
	}
	list, err := scanOffers(rows)
	if err != nil {
		return Offer{}, err
	}
	if len(list) == 0 {
		return Offer{}, ErrOfferGone
	}
	return list[0], nil
}

// lockPair locks two players' hideouts in a fixed order (by user id) so two
// families trading with each other at once cannot deadlock.
func (s *Service) lockPair(ctx context.Context, tx pgx.Tx, a, b string, now time.Time) (*hideoutRow, *hideoutRow, error) {
	first, second := a, b
	if second < first {
		first, second = second, first
	}
	h1, err := s.lockHideoutByUser(ctx, tx, first, now)
	if err != nil {
		return nil, nil, err
	}
	h2, err := s.lockHideoutByUser(ctx, tx, second, now)
	if err != nil {
		return nil, nil, err
	}
	if first == a {
		return h1, h2, nil
	}
	return h2, h1, nil
}

// Buy takes qty units from an open offer: the buyer pays price × qty fish,
// the seller receives it minus the fee, the buyer receives the goods. Goods
// may land above the buyer's storage cap; production then pauses until the
// stock drops below it, as with rewards.
func (s *Service) Buy(ctx context.Context, userID, offerID string, qty int64) (Offer, error) {
	if qty <= 0 || qty > MaxOfferQty {
		return Offer{}, ErrBadOffer
	}
	var sellerID string
	if err := s.pool.QueryRow(ctx, `SELECT seller_id FROM trade_offers WHERE id = $1`, offerID).Scan(&sellerID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Offer{}, ErrOfferGone
		}
		return Offer{}, fmt.Errorf("hideout: offer seller: %w", err)
	}
	if sellerID == userID {
		return Offer{}, ErrOwnOffer
	}
	now := s.now()
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Offer{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	buyer, seller, err := s.lockPair(ctx, tx, userID, sellerID, now)
	if err != nil {
		return Offer{}, err
	}
	var good, status string
	var left, price int64
	if err := tx.QueryRow(ctx, `SELECT good, qty_left, price_fish, status FROM trade_offers WHERE id = $1 FOR UPDATE`, offerID).
		Scan(&good, &left, &price, &status); err != nil {
		return Offer{}, fmt.Errorf("hideout: lock offer: %w", err)
	}
	if status != "OPEN" || left <= 0 {
		return Offer{}, ErrOfferGone
	}
	if qty > left {
		qty = left
	}
	total := qty * price
	fee := TradeFee(total)
	for _, h := range []*hideoutRow{buyer, seller} {
		if err := s.syncStock(ctx, tx, h, now); err != nil {
			return Offer{}, err
		}
	}
	if !CanAfford(buyer.stock, Cost{Fish: total}) {
		return Offer{}, ErrInsufficientStock
	}
	buyer.stock = Pay(buyer.stock, Cost{Fish: total})
	buyer.stock[good] += qty * Milli
	seller.stock[Fish] += (total - fee) * Milli
	for _, h := range []*hideoutRow{buyer, seller} {
		if err := s.persistStock(ctx, tx, h); err != nil {
			return Offer{}, err
		}
	}
	if _, err := tx.Exec(ctx,
		`UPDATE trade_offers SET qty_left = qty_left - $2,
		   status = CASE WHEN qty_left - $2 = 0 THEN 'FILLED' ELSE status END,
		   closed_at = CASE WHEN qty_left - $2 = 0 THEN $3::timestamptz ELSE closed_at END
		 WHERE id = $1`, offerID, qty, now); err != nil {
		return Offer{}, fmt.Errorf("hideout: fill offer: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO trade_fills (offer_id, buyer_id, qty, fish_paid, fee_fish, created_at) VALUES ($1, $2, $3, $4, $5, $6)`,
		offerID, userID, qty, total, fee, now); err != nil {
		return Offer{}, fmt.Errorf("hideout: record fill: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO notifications (user_id, kind, payload)
		 SELECT $1, 'trade_sold', jsonb_build_object('buyer', u.username, 'good', $3::text, 'qty', $4::bigint, 'fish', $5::bigint)
		   FROM users u WHERE u.id = $2`,
		sellerID, userID, good, qty, total-fee); err != nil {
		return Offer{}, fmt.Errorf("hideout: notify sale: %w", err)
	}
	o, err := s.offer(ctx, tx, userID, offerID)
	if err != nil {
		return Offer{}, err
	}
	return o, tx.Commit(ctx)
}

// CancelOffer closes the seller's open offer and returns the unsold goods.
func (s *Service) CancelOffer(ctx context.Context, userID, offerID string) (Offer, error) {
	now := s.now()
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Offer{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	c, err := s.lockHideoutByUser(ctx, tx, userID, now)
	if err != nil {
		return Offer{}, err
	}
	var sellerID, good, status string
	var left int64
	err = tx.QueryRow(ctx, `SELECT seller_id, good, qty_left, status FROM trade_offers WHERE id = $1 FOR UPDATE`, offerID).
		Scan(&sellerID, &good, &left, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		return Offer{}, ErrOfferGone
	}
	if err != nil {
		return Offer{}, fmt.Errorf("hideout: lock offer: %w", err)
	}
	if sellerID != userID {
		return Offer{}, ErrNotYourOffer
	}
	if status != "OPEN" {
		return Offer{}, ErrOfferGone
	}
	if err := s.syncStock(ctx, tx, c, now); err != nil {
		return Offer{}, err
	}
	c.stock[good] += left * Milli
	if err := s.persistStock(ctx, tx, c); err != nil {
		return Offer{}, err
	}
	if _, err := tx.Exec(ctx, `UPDATE trade_offers SET status = 'CANCELLED', closed_at = $2 WHERE id = $1`, offerID, now); err != nil {
		return Offer{}, fmt.Errorf("hideout: cancel offer: %w", err)
	}
	o, err := s.offer(ctx, tx, userID, offerID)
	if err != nil {
		return Offer{}, err
	}
	return o, tx.Commit(ctx)
}
