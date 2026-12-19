package httpapi

import (
	"context"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"
)

// Cosmetics («ظاهر»): profile frames and name colours. They change how a
// player looks to others and never how they fight. Players earn them from
// the invite ladder, the season pass, events and VIP; none is sold for
// fight power.

type cosmetic struct {
	Key  string `json:"key"`
	Kind string `json:"kind"` // FRAME or COLOR
	// Source says where it comes from, for the locked state on screen.
	Source string `json:"source"`
}

// cosmeticCatalog is every cosmetic that exists. Keys are stable: the
// client maps them to art and words.
var cosmeticCatalog = []cosmetic{
	{"frame_ice", "FRAME", "invite"},
	{"frame_gold", "FRAME", "invite"},
	{"frame_godfather", "FRAME", "invite"},
	{"frame_season", "FRAME", "season"},
	{"frame_event", "FRAME", "event"},
	{"frame_vip", "FRAME", "vip"},
	{"frame_pass", "FRAME", "pass"},
	{"frame_pass_gold", "FRAME", "pass"},
	{"frame_chest", "FRAME", "chest"},
	{"frame_explorer", "FRAME", "expedition"},
	{"frame_champion", "FRAME", "champion"},
	{"color_ice", "COLOR", "invite"},
	{"color_gold", "COLOR", "season"},
	{"color_rose", "COLOR", "event"},
	{"color_vip", "COLOR", "vip"},
	{"color_pass", "COLOR", "pass"},
	{"color_pass_gold", "COLOR", "pass"},
	{"color_mint", "COLOR", "chest"},
}

func cosmeticKind(key string) string {
	for _, c := range cosmeticCatalog {
		if c.Key == key {
			return c.Kind
		}
	}
	return ""
}

// grantCosmetic gives a cosmetic inside the caller's tx; owning it twice
// is fine.
func grantCosmetic(ctx context.Context, tx pgx.Tx, userID, key, source string) error {
	if cosmeticKind(key) == "" {
		return nil
	}
	_, err := tx.Exec(ctx, `INSERT INTO player_cosmetics (user_id, key, source) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, userID, key, source)
	return err
}

// playerStyle is what a player wears on their card.
type playerStyle struct {
	Frame     *string `json:"frame"`
	NameColor *string `json:"nameColor"`
}

func (s *Server) styleOf(ctx context.Context, userID string) playerStyle {
	var st playerStyle
	_ = s.store.Pool().QueryRow(ctx, `SELECT frame, name_color FROM player_style WHERE user_id = $1`, userID).Scan(&st.Frame, &st.NameColor)
	// VIP looks are worn only while VIP lasts.
	if (st.Frame != nil && vipCosmetics[*st.Frame]) || (st.NameColor != nil && vipCosmetics[*st.NameColor]) {
		if s.vipUntil(ctx, s.store.Pool(), userID) == nil {
			if st.Frame != nil && vipCosmetics[*st.Frame] {
				st.Frame = nil
			}
			if st.NameColor != nil && vipCosmetics[*st.NameColor] {
				st.NameColor = nil
			}
		}
	}
	return st
}

// GET /cosmetics
func (s *Server) handleCosmetics(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	owned := map[string]bool{}
	rows, err := s.store.Pool().Query(r.Context(), `SELECT key FROM player_cosmetics WHERE user_id = $1`, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	for rows.Next() {
		var k string
		if rows.Scan(&k) == nil {
			owned[k] = true
		}
	}
	rows.Close()
	if s.vipUntil(r.Context(), s.store.Pool(), user.ID) != nil {
		for k := range vipCosmetics {
			owned[k] = true
		}
	}
	type row struct {
		cosmetic
		Owned bool `json:"owned"`
	}
	out := make([]row, 0, len(cosmeticCatalog))
	for _, c := range cosmeticCatalog {
		out = append(out, row{c, owned[c.Key]})
	}
	writeJSON(w, http.StatusOK, map[string]any{"cosmetics": out, "style": s.styleOf(r.Context(), user.ID)})
}

type styleRequest struct {
	Frame     string `json:"frame"`
	NameColor string `json:"nameColor"`
}

// PUT /cosmetics/style: wear an owned frame and name colour ("" for none).
func (s *Server) handlePutStyle(w http.ResponseWriter, r *http.Request) {
	user := UserFromContext(r.Context())
	if s.familyLimited(w, user.ID) {
		return
	}
	var req styleRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	req.Frame, req.NameColor = strings.TrimSpace(req.Frame), strings.TrimSpace(req.NameColor)
	check := func(key, kind string) bool {
		if key == "" {
			return true
		}
		if cosmeticKind(key) != kind {
			return false
		}
		if vipCosmetics[key] {
			return s.vipUntil(r.Context(), s.store.Pool(), user.ID) != nil
		}
		var ok bool
		_ = s.store.Pool().QueryRow(r.Context(), `SELECT EXISTS (SELECT 1 FROM player_cosmetics WHERE user_id = $1 AND key = $2)`, user.ID, key).Scan(&ok)
		return ok
	}
	if !check(req.Frame, "FRAME") || !check(req.NameColor, "COLOR") {
		writeError(w, http.StatusConflict, CodeNotAllowed, "you do not own that")
		return
	}
	nullable := func(s string) *string {
		if s == "" {
			return nil
		}
		return &s
	}
	if _, err := s.store.Pool().Exec(r.Context(), `
		INSERT INTO player_style (user_id, frame, name_color) VALUES ($1, $2, $3)
		ON CONFLICT (user_id) DO UPDATE SET frame = EXCLUDED.frame, name_color = EXCLUDED.name_color, updated_at = now()`,
		user.ID, nullable(req.Frame), nullable(req.NameColor)); err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "internal server error")
		return
	}
	writeJSON(w, http.StatusOK, s.styleOf(r.Context(), user.ID))
}
