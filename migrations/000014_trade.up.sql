-- Goods market between families (like a trading post). A seller lists a
-- district good for a fish price per unit; the goods leave the seller's
-- hideout at listing (escrow on the offer row) and go to buyers as they
-- buy. Goods and fish are in-game only, never Cash, so this stays outside
-- the money ledger. A 2% fish fee on every sale is burnt (a fish sink).
CREATE TABLE trade_offers (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    seller_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    good        text NOT NULL CHECK (good IN ('ice', 'pearls', 'contraband', 'arms')),
    qty_total   bigint NOT NULL CHECK (qty_total > 0),
    qty_left    bigint NOT NULL CHECK (qty_left >= 0 AND qty_left <= qty_total),
    price_fish  bigint NOT NULL CHECK (price_fish > 0),
    status      text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'FILLED', 'CANCELLED')),
    created_at  timestamptz NOT NULL DEFAULT now(),
    closed_at   timestamptz
);
CREATE INDEX trade_offers_book_idx ON trade_offers (good, price_fish, created_at) WHERE status = 'OPEN';
CREATE INDEX trade_offers_seller_idx ON trade_offers (seller_id, created_at DESC);

CREATE TABLE trade_fills (
    id         bigserial PRIMARY KEY,
    offer_id   uuid NOT NULL REFERENCES trade_offers(id) ON DELETE CASCADE,
    buyer_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    qty        bigint NOT NULL CHECK (qty > 0),
    fish_paid  bigint NOT NULL CHECK (fish_paid > 0),
    fee_fish   bigint NOT NULL CHECK (fee_fish >= 0),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trade_fills_buyer_idx ON trade_fills (buyer_id);
CREATE INDEX trade_fills_offer_idx ON trade_fills (offer_id);
