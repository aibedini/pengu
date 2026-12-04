package httpapi

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"

	"pengu/internal/auth"
	"pengu/internal/ledger"
	"pengu/internal/night"
	"pengu/internal/store"
)

// Fake players with varied stats for dev testing.
var fakePlayers = []struct {
	Username string
	Power    int
	Guard    int
	Speed    int
	Tactics  int
}{
	{Username: "glacierking", Power: 12, Guard: 8, Speed: 6, Tactics: 4},
	{Username: "nocturne", Power: 4, Guard: 4, Speed: 12, Tactics: 10},
	{Username: "snowblind", Power: 8, Guard: 12, Speed: 4, Tactics: 6},
	{Username: "blackice", Power: 6, Guard: 6, Speed: 6, Tactics: 12},
	{Username: "frostbite", Power: 10, Guard: 5, Speed: 8, Tactics: 7},
	{Username: "shadowfloe", Power: 3, Guard: 15, Speed: 3, Tactics: 9},
	// Seven bots + the signed-in tester make an even bracket.
	{Username: "icepick", Power: 7, Guard: 7, Speed: 7, Tactics: 7},
}

const devFakePassword = "1234567890"

type seedResult struct {
	Username string `json:"username"`
	UserID   string `json:"userId"`
	Status   string `json:"status"`
	Power    int    `json:"power"`
	Guard    int    `json:"guard"`
	Speed    int    `json:"speed"`
	Tactics  int    `json:"tactics"`
}

type devRunFightResponse struct {
	Night     string       `json:"night"`
	Seeded    []seedResult `json:"seeded"`
	Locked    int          `json:"locked"`
	Skipped   int          `json:"skipped"`
	Paired    int          `json:"paired"`
	Fights    []fightInfo  `json:"fights"`
	Unmatched int          `json:"unmatched"`
}

type fightInfo struct {
	FightID string `json:"fightId"`
	PlayerA string `json:"playerA"`
	PlayerB string `json:"playerB"`
	ResultA string `json:"resultA"`
	ResultB string `json:"resultB"`
}

// handleDevRunFight seeds fake users and triggers the night fight cycle.
func (s *Server) handleDevRunFight(w http.ResponseWriter, r *http.Request) {
	if s.cfg.IsProduction() {
		writeError(w, http.StatusNotFound, CodeNotFound, "not found")
		return
	}

	ctx := r.Context()
	passwordHash, err := auth.HashPassword(devFakePassword)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "hash dev password: "+err.Error())
		return
	}
	var seeded []seedResult
	for _, fp := range fakePlayers {
		res, err := s.seedPlayer(ctx, fp, passwordHash)
		if err != nil {
			log.Printf("dev: seed %s: %v", fp.Username, err)
			writeError(w, http.StatusInternalServerError, CodeInternal,
				fmt.Sprintf("seed %s failed: %v", fp.Username, err))
			return
		}
		seeded = append(seeded, res)
	}

	// Use the first unused night so every button press creates a fresh,
	// idempotent dev bracket instead of reusing an already-completed run.
	svc := night.New(s.cfg, s.store, s.ledger)
	tonight, err := s.nextDevNight(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, CodeInternal, "choose dev night: "+err.Error())
		return
	}
	playerIDs := make([]string, 0, len(seeded)+1)
	for _, player := range seeded {
		playerIDs = append(playerIDs, player.UserID)
	}
	// The signed-in tester joins tonight's bracket (if they can cover the
	// stakes), and everyone gets a hideout so the turf war runs too.
	if cookie, err := r.Cookie(SessionCookieName); err == nil {
		if user, _, err := s.store.GetSessionUser(ctx, auth.HashSessionToken(cookie.Value)); err == nil {
			playerIDs = append(playerIDs, user.ID)
		}
	}
	for _, id := range playerIDs {
		if err := s.hideout.Ensure(ctx, id); err != nil {
			writeError(w, http.StatusInternalServerError, CodeInternal, "hideout: "+err.Error())
			return
		}
	}
	locked, skipped, err := svc.LockPlayers(ctx, tonight, playerIDs)
	if err != nil {
		log.Printf("dev: lock phase: %v", err)
		writeError(w, http.StatusInternalServerError, CodeInternal, "lock phase: "+err.Error())
		return
	}
	if err := svc.RunNight(ctx, tonight); err != nil {
		log.Printf("dev: run night: %v", err)
		writeError(w, http.StatusInternalServerError, CodeInternal, "run night: "+err.Error())
		return
	}

	// Read back fights via raw query.
	nightStr := tonight.Format("2006-01-02")
	fightInfos, unmatched := s.readNightResults(ctx, nightStr)

	writeJSON(w, http.StatusOK, devRunFightResponse{
		Night:     nightStr,
		Seeded:    seeded,
		Locked:    locked,
		Skipped:   skipped,
		Paired:    len(fightInfos),
		Fights:    fightInfos,
		Unmatched: unmatched,
	})
}

func (s *Server) nextDevNight(ctx context.Context) (time.Time, error) {
	local := time.Now().In(s.gameTimezone())
	candidate := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, local.Location())
	for range 366 {
		_, err := s.store.GetNightRun(ctx, candidate.Format("2006-01-02"))
		if errors.Is(err, pgx.ErrNoRows) {
			return candidate, nil
		}
		if err != nil {
			return time.Time{}, err
		}
		candidate = candidate.AddDate(0, 0, 1)
	}
	return time.Time{}, fmt.Errorf("no unused dev night available")
}

func (s *Server) readNightResults(ctx context.Context, night string) ([]fightInfo, int) {
	rows, err := s.store.Pool().Query(ctx,
		`SELECT f.id, fp1.user_id, fp1.result, fp2.user_id, fp2.result
		 FROM fights f
		 JOIN fight_players fp1 ON fp1.fight_id = f.id AND fp1.side = 'PLAYER'
		 JOIN fight_players fp2 ON fp2.fight_id = f.id AND fp2.side = 'OPPONENT'
		 WHERE f.night = $1`, night)
	if err != nil {
		log.Printf("dev: query fights: %v", err)
		return nil, 0
	}
	defer rows.Close()

	var fights []fightInfo
	pairedIDs := map[string]bool{}
	for rows.Next() {
		var fi fightInfo
		var resA, resB *string
		if err := rows.Scan(&fi.FightID, &fi.PlayerA, &resA, &fi.PlayerB, &resB); err != nil {
			log.Printf("dev: scan fight: %v", err)
			continue
		}
		fi.ResultA = ptrToString(resA)
		fi.ResultB = ptrToString(resB)
		fights = append(fights, fi)
		pairedIDs[fi.PlayerA] = true
		pairedIDs[fi.PlayerB] = true
	}

	lockedIDs, _ := s.store.LockedPlayerIDs(ctx, night)
	unmatched := 0
	for _, pid := range lockedIDs {
		if !pairedIDs[pid] {
			unmatched++
		}
	}
	return fights, unmatched
}

func (s *Server) seedPlayer(ctx context.Context, fp struct {
	Username string
	Power    int
	Guard    int
	Speed    int
	Tactics  int
}, passwordHash string) (seedResult, error) {
	user, err := s.store.GetUserByUsername(ctx, fp.Username)
	if err != nil {
		// Create new user.
		var admission store.Admission
		user, admission, err = s.store.CreateUserWithAdmission(ctx, fp.Username,
			passwordHash,
			s.cfg.PlayerCap(), 48*time.Hour, "")
		if err != nil {
			return seedResult{}, fmt.Errorf("create user %s: %w", fp.Username, err)
		}
		if admission.Status != store.AdmissionActive {
			if err := s.activatePlayer(ctx, user.ID); err != nil {
				return seedResult{}, fmt.Errorf("activate %s: %w", fp.Username, err)
			}
		}
	} else {
		// Existing user: ensure they are active.
		admission, err := s.store.GetAdmission(ctx, user.ID)
		if err == nil && admission.Status != store.AdmissionActive {
			if err := s.activatePlayer(ctx, user.ID); err != nil {
				return seedResult{}, fmt.Errorf("activate existing %s: %w", fp.Username, err)
			}
		}
	}
	// Repair fixtures created by older dev builds that used a placeholder
	// Argon2 string, and keep the documented dev password deterministic.
	if _, err := s.store.Pool().Exec(ctx,
		`UPDATE users SET password_hash = $2 WHERE id = $1`, user.ID, passwordHash,
	); err != nil {
		return seedResult{}, fmt.Errorf("set dev password for %s: %w", fp.Username, err)
	}

	// Set custom stats and ensure funds.
	if err := s.setupPlayerStats(ctx, user.ID, fp.Power, fp.Guard, fp.Speed, fp.Tactics); err != nil {
		return seedResult{}, fmt.Errorf("stats %s: %w", fp.Username, err)
	}

	return seedResult{
		Username: fp.Username,
		UserID:   user.ID,
		Status:   store.AdmissionActive,
		Power:    fp.Power,
		Guard:    fp.Guard,
		Speed:    fp.Speed,
		Tactics:  fp.Tactics,
	}, nil
}

func (s *Server) activatePlayer(ctx context.Context, userID string) error {
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	if err := s.store.CreateDepositCredited(ctx, tx, userID,
		fmt.Sprintf("0xdev%064x", time.Now().UnixNano()), float64(10)); err != nil {
		return err
	}

	cashAcct, err := s.ledger.EnsureUserAccount(ctx, tx, userID, ledger.CurrencyCash)
	if err != nil {
		return err
	}
	vAcct, err := s.ledger.EnsureUserAccount(ctx, tx, userID, ledger.CurrencyVoucher)
	if err != nil {
		return err
	}
	if _, err := s.ledger.Post(ctx, tx, "dev:activation:"+userID, "activation_mint",
		map[string]any{"dev": true},
		[]ledger.Entry{
			{AccountID: cashAcct, Amount: s.cfg.ActivationCashCoins},
			{AccountID: ledger.SystemSourceCashID, Amount: -s.cfg.ActivationCashCoins},
			{AccountID: vAcct, Amount: s.cfg.ActivationVoucherCoins},
			{AccountID: ledger.SystemSourceVoucherID, Amount: -s.cfg.ActivationVoucherCoins},
		}); err != nil {
		return err
	}

	if _, err := tx.Exec(ctx,
		`UPDATE admissions SET status = 'ACTIVE', activated_at = now() WHERE user_id = $1`, userID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *Server) setupPlayerStats(ctx context.Context, userID string, power, guard, speed, tactics int) error {
	tx, err := s.store.BeginTx(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	if _, err := tx.Exec(ctx,
		`UPDATE player_stats SET power=$2, guard=$3, speed=$4, tactics=$5,
		 combat_rating=$6, updated_at=now() WHERE user_id=$1`,
		userID, power, guard, speed, tactics,
		store.CombatRating(power, guard, speed, tactics)); err != nil {
		return err
	}

	// Ensure enough coins for stake.
	bal, _ := s.ledger.Balances(ctx, userID)
	if bal.CashCoins < s.cfg.FightStakeCoins {
		needed := s.cfg.FightStakeCoins*10 - bal.CashCoins
		cashAcct, err := s.ledger.EnsureUserAccount(ctx, tx, userID, ledger.CurrencyCash)
		if err != nil {
			return err
		}
		if _, err := s.ledger.Post(ctx, tx, "dev:fund:"+userID, "dev_fund",
			map[string]any{"dev": true},
			[]ledger.Entry{
				{AccountID: cashAcct, Amount: needed},
				{AccountID: ledger.SystemSourceCashID, Amount: -needed},
			}); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func ptrToString(s *string) string {
	if s == nil {
		return "?"
	}
	return *s
}
