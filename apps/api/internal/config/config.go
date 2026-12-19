// Package config loads PENGU API configuration from environment variables,
// with development defaults matching the repo-root .env.example.
package config

import (
	"bufio"
	"fmt"
	"math"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// Config holds all runtime configuration for the API and worker processes.
type Config struct {
	AppEnv string
	Port   int

	DatabaseURL string

	SessionSecret             string
	SessionTTL                time.Duration
	AdminSessionSecret        string
	AdminSessionTTL           time.Duration
	AdminStepUpTTL            time.Duration
	AdminRPID                 string
	AdminRPOrigins            []string
	AdminBootstrapHandle      string
	AdminBootstrapDisplayName string
	AdminBootstrapToken       string
	AdminTwoManThreshold      int64
	AdminWithdrawalThreshold  int64

	MaxActivePlayers int

	// ValkeyURL (redis://host:6379/0) enables rate limits shared across API
	// replicas. Empty keeps them process-local.
	ValkeyURL string
	// TrustedProxyCIDRs lists reverse proxies (e.g. Caddy on the compose
	// network) whose X-Forwarded-For header is trusted for client IPs.
	TrustedProxyCIDRs []string
	GameTimezone      string
	LoadoutLockTime   string
	// PairingTime is when stakes are escrowed and tonight's opponents are
	// announced (planning night). Builds stay editable until LoadoutLockTime.
	PairingTime string
	// PracticeNights: a new fighter's first N nights have no stake (fish
	// and XP only, against other new fighters). 0 turns practice off.
	PracticeNights int
	// NightWorkers: how many night fights settle at once (capped at half
	// the database pool so a fight never waits on a connection it holds).
	NightWorkers int
	FightTime    string

	// FakeMoneyMode accepts any well-formed tx hash as a verified deposit.
	// When false, chain verification is required (not yet implemented).
	FakeMoneyMode bool

	// Economy
	ActivationDepositUSDT  int
	ActivationCashCoins    int64
	ActivationVoucherCoins int64
	FightStakeCoins        int64
	FightWinnerPayout      int64
	FightLoserPayout       int64
	FightDrawPayout        int64
	CoinsPerUSDT           int64
	WithdrawalFeeUSDT      int64

	// Turf wars (district = team). TurfStakeCoins is escrowed per fighter
	// at lock; the winning district's fighters split the pot, minus
	// TurfHouseCutPct percent kept by the house.
	TurfStakeCoins  int64
	TurfHouseCutPct int64
	// DistrictMoveCooldown is how long a family must wait between moves.
	DistrictMoveCooldown time.Duration

	// CoinValueToman is the display price of one coin in toman.
	CoinValueToman int64

	// BSC (testnet only for MVP)
	BSCChainID              int64
	BSCRPCPrimary           string
	BSCRPCFallback          string
	USDTContractTestnet     string
	TreasuryAddress         string
	DepositMinConfirmations int64

	// Outside notifications. A channel with no token is simply off.
	// PublicAppURL is the player app's address, used in bot messages.
	PublicAppURL     string
	TelegramBotToken string
	TelegramBotName  string
	TelegramAPIBase  string
	BaleBotToken     string
	BaleBotName      string
	BaleAPIBase      string
	VAPIDPublicKey   string
	VAPIDPrivateKey  string
	VAPIDSubject     string
}

// PlayerCap returns the active-player capacity. MAX_ACTIVE_PLAYERS=0 (the
// default) means no cap: every signup is invited immediately.
func (c Config) PlayerCap() int {
	if c.MaxActivePlayers <= 0 {
		return math.MaxInt32
	}
	return c.MaxActivePlayers
}

// IsProduction reports whether the app runs in production mode.
func (c Config) IsProduction() bool { return c.AppEnv == "production" }

// Load reads configuration from the process environment. If a .env file
// exists at the current directory or a repo root above it, its values are
// loaded first without overriding variables that are already set.
func Load() (Config, error) {
	loadDotEnv()

	cfg := Config{
		AppEnv:                    getEnv("APP_ENV", "development"),
		Port:                      getEnvInt("PORT", 8080),
		DatabaseURL:               getEnv("DATABASE_URL", "postgres://pengu:change-me-in-prod@localhost:5432/pengu?sslmode=disable"),
		SessionSecret:             getEnv("SESSION_SECRET", "change-me-32-bytes-random-hex-string"),
		SessionTTL:                time.Duration(getEnvInt("SESSION_TTL_HOURS", 168)) * time.Hour,
		AdminSessionSecret:        getEnv("ADMIN_SESSION_SECRET", "change-me-different-32-bytes-random-hex"),
		AdminSessionTTL:           time.Duration(getEnvInt("ADMIN_SESSION_TTL_MINUTES", 30)) * time.Minute,
		AdminStepUpTTL:            time.Duration(getEnvInt("ADMIN_STEP_UP_TTL_MINUTES", 5)) * time.Minute,
		AdminRPID:                 getEnv("ADMIN_WEBAUTHN_RP_ID", "localhost"),
		AdminRPOrigins:            splitCSV(getEnv("ADMIN_WEBAUTHN_ORIGINS", "http://localhost:3001,http://localhost:3000")),
		AdminBootstrapHandle:      getEnv("ADMIN_BOOTSTRAP_HANDLE", ""),
		AdminBootstrapDisplayName: getEnv("ADMIN_BOOTSTRAP_DISPLAY_NAME", "Bootstrap Administrator"),
		AdminBootstrapToken:       getEnv("ADMIN_BOOTSTRAP_TOKEN", ""),
		AdminTwoManThreshold:      int64(getEnvInt("ADMIN_TWO_MAN_THRESHOLD_COINS", 10000)),
		AdminWithdrawalThreshold:  int64(getEnvInt("ADMIN_WITHDRAWAL_TWO_MAN_THRESHOLD_COINS", 50000)),

		MaxActivePlayers:  getEnvInt("MAX_ACTIVE_PLAYERS", 0),
		ValkeyURL:         getEnv("VALKEY_URL", ""),
		TrustedProxyCIDRs: splitCSV(getEnv("TRUSTED_PROXY_CIDRS", "")),
		GameTimezone:      getEnv("GAME_TIMEZONE", "UTC"),
		LoadoutLockTime:   getEnv("LOADOUT_LOCK_TIME", "23:55"),
		PairingTime:       getEnv("PAIRING_TIME", "22:00"),
		PracticeNights:    getEnvInt("PRACTICE_NIGHTS", 3),
		NightWorkers:      getEnvInt("NIGHT_WORKERS", 8),
		FightTime:         getEnv("FIGHT_TIME", "00:00"),
		FakeMoneyMode:     getEnvBool("FAKE_MONEY_MODE", true),

		ActivationDepositUSDT:  getEnvInt("ACTIVATION_DEPOSIT_USDT", 10),
		ActivationCashCoins:    int64(getEnvInt("ACTIVATION_CASH_COINS", 1000)),
		ActivationVoucherCoins: int64(getEnvInt("ACTIVATION_VOUCHER_COINS", 500)),
		FightStakeCoins:        int64(getEnvInt("FIGHT_STAKE_COINS", 100)),
		FightWinnerPayout:      int64(getEnvInt("FIGHT_WINNER_PAYOUT", 150)),
		FightLoserPayout:       int64(getEnvInt("FIGHT_LOSER_PAYOUT", 50)),
		FightDrawPayout:        int64(getEnvInt("FIGHT_DRAW_PAYOUT", 100)),
		CoinsPerUSDT:           int64(getEnvInt("COINS_PER_USDT", 100)),
		WithdrawalFeeUSDT:      int64(getEnvInt("WITHDRAWAL_FEE_USDT", 1)),

		TurfStakeCoins:       int64(getEnvInt("TURF_STAKE_COINS", 20)),
		TurfHouseCutPct:      int64(getEnvInt("TURF_HOUSE_CUT_PCT", 0)),
		DistrictMoveCooldown: time.Duration(getEnvInt("DISTRICT_MOVE_COOLDOWN_HOURS", 168)) * time.Hour,
		CoinValueToman:       int64(getEnvInt("COIN_VALUE_TOMAN", 1000)),

		BSCChainID:              int64(getEnvInt("BSC_CHAIN_ID", 97)),
		BSCRPCPrimary:           getEnv("BSC_RPC_PRIMARY", "https://data-seed-prebsc-1-s1.binance.org:8545"),
		BSCRPCFallback:          getEnv("BSC_RPC_FALLBACK", "https://data-seed-prebsc-1-s2.binance.org:8545"),
		USDTContractTestnet:     getEnv("USDT_CONTRACT_TESTNET", "0x337610d27c682E347C9cD60BD4b3b107C9d34dDd"),
		TreasuryAddress:         getEnv("TREASURY_ADDRESS", "0x0000000000000000000000000000000000000000"),
		DepositMinConfirmations: int64(getEnvInt("DEPOSIT_MIN_CONFIRMATIONS", 15)),

		PublicAppURL:     strings.TrimRight(getEnv("PUBLIC_APP_URL", "http://localhost:3000"), "/"),
		TelegramBotToken: getEnv("TELEGRAM_BOT_TOKEN", ""),
		TelegramBotName:  strings.TrimPrefix(getEnv("TELEGRAM_BOT_NAME", ""), "@"),
		TelegramAPIBase:  strings.TrimRight(getEnv("TELEGRAM_API_BASE", "https://api.telegram.org"), "/"),
		BaleBotToken:     getEnv("BALE_BOT_TOKEN", ""),
		BaleBotName:      strings.TrimPrefix(getEnv("BALE_BOT_NAME", ""), "@"),
		BaleAPIBase:      strings.TrimRight(getEnv("BALE_API_BASE", "https://tapi.bale.ai"), "/"),
		VAPIDPublicKey:   getEnv("VAPID_PUBLIC_KEY", ""),
		VAPIDPrivateKey:  getEnv("VAPID_PRIVATE_KEY", ""),
		VAPIDSubject:     getEnv("VAPID_SUBJECT", "mailto:admin@example.com"),
	}

	if cfg.IsProduction() {
		if strings.HasPrefix(cfg.SessionSecret, "change-me") || len(cfg.SessionSecret) < 32 {
			return Config{}, fmt.Errorf("config: SESSION_SECRET must be at least 32 characters and non-default in production")
		}
		if cfg.DatabaseURL == "" {
			return Config{}, fmt.Errorf("config: DATABASE_URL must be set in production")
		}
		if strings.HasPrefix(cfg.AdminSessionSecret, "change-me") || len(cfg.AdminSessionSecret) < 32 {
			return Config{}, fmt.Errorf("config: ADMIN_SESSION_SECRET must be at least 32 characters and non-default in production")
		}
		if cfg.SessionSecret == cfg.AdminSessionSecret {
			return Config{}, fmt.Errorf("config: player and admin session secrets must be different in production")
		}
		if cfg.AdminRPID == "localhost" {
			return Config{}, fmt.Errorf("config: ADMIN_WEBAUTHN_RP_ID must not be localhost in production")
		}
		for _, origin := range cfg.AdminRPOrigins {
			parsed, err := url.Parse(origin)
			host := parsed.Hostname()
			if err != nil || parsed.Scheme != "https" || host == "" || host == "localhost" ||
				parsed.User != nil || parsed.Path != "" || parsed.RawQuery != "" || parsed.Fragment != "" ||
				(host != cfg.AdminRPID && !strings.HasSuffix(host, "."+cfg.AdminRPID)) {
				return Config{}, fmt.Errorf("config: ADMIN_WEBAUTHN_ORIGINS must contain only valid non-local HTTPS origins in production")
			}
		}
	}
	if cfg.MaxActivePlayers < 0 {
		return Config{}, fmt.Errorf("config: MAX_ACTIVE_PLAYERS must be >= 0 (0 = no cap)")
	}
	if cfg.TurfStakeCoins < 0 || cfg.TurfHouseCutPct < 0 || cfg.TurfHouseCutPct > 50 {
		return Config{}, fmt.Errorf("config: TURF_STAKE_COINS must be >= 0 and TURF_HOUSE_CUT_PCT 0..50")
	}
	if cfg.CoinValueToman < 1 {
		return Config{}, fmt.Errorf("config: COIN_VALUE_TOMAN must be >= 1")
	}
	if cfg.AdminSessionTTL <= 0 || cfg.AdminStepUpTTL <= 0 || cfg.AdminStepUpTTL > cfg.AdminSessionTTL {
		return Config{}, fmt.Errorf("config: admin session/step-up TTL values are invalid")
	}
	if cfg.AdminTwoManThreshold < 1 || cfg.AdminWithdrawalThreshold < 1 {
		return Config{}, fmt.Errorf("config: admin approval thresholds must be positive")
	}
	if cfg.AdminRPID == "" || len(cfg.AdminRPOrigins) == 0 {
		return Config{}, fmt.Errorf("config: ADMIN_WEBAUTHN_RP_ID and ADMIN_WEBAUTHN_ORIGINS are required")
	}
	if _, err := time.LoadLocation(cfg.GameTimezone); err != nil {
		return Config{}, fmt.Errorf("config: invalid GAME_TIMEZONE %q: %w", cfg.GameTimezone, err)
	}
	for name, v := range map[string]string{"LOADOUT_LOCK_TIME": cfg.LoadoutLockTime, "FIGHT_TIME": cfg.FightTime, "PAIRING_TIME": cfg.PairingTime} {
		if !validHHMM(v) {
			return Config{}, fmt.Errorf("config: %s must be HH:MM (24h), got %q", name, v)
		}
	}
	return cfg, nil
}

func splitCSV(value string) []string {
	parts := strings.Split(value, ",")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		if v := strings.TrimSpace(part); v != "" {
			out = append(out, v)
		}
	}
	return out
}

// validHHMM reports whether s is a 24h "HH:MM" time of day.
func validHHMM(s string) bool {
	if len(s) != 5 || s[2] != ':' {
		return false
	}
	hh, err1 := strconv.Atoi(s[:2])
	mm, err2 := strconv.Atoi(s[3:])
	if err1 != nil || err2 != nil {
		return false
	}
	return hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59
}

func getEnv(key, fallback string) string {
	if v, ok := os.LookupEnv(key); ok && v != "" {
		return v
	}
	return fallback
}

func getEnvInt(key string, fallback int) int {
	if v, ok := os.LookupEnv(key); ok && v != "" {
		if n, err := strconv.Atoi(strings.TrimSpace(v)); err == nil {
			return n
		}
	}
	return fallback
}

func getEnvBool(key string, fallback bool) bool {
	if v, ok := os.LookupEnv(key); ok && v != "" {
		if b, err := strconv.ParseBool(strings.TrimSpace(v)); err == nil {
			return b
		}
	}
	return fallback
}

// loadDotEnv looks for a .env file in the working directory and up to three
// parent directories (repo root when running from apps/api). Existing
// environment variables win over .env values. Missing file is not an error.
func loadDotEnv() {
	dir, err := os.Getwd()
	if err != nil {
		return
	}
	for i := 0; i < 4; i++ {
		path := filepath.Join(dir, ".env")
		if st, err := os.Stat(path); err == nil && !st.IsDir() {
			parseDotEnv(path)
			return
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return
		}
		dir = parent
	}
}

func parseDotEnv(path string) {
	f, err := os.Open(path)
	if err != nil {
		return
	}
	defer f.Close()

	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		k = strings.TrimSpace(k)
		v = strings.TrimSpace(v)
		v = strings.Trim(v, `"'`)
		if k == "" {
			continue
		}
		if _, exists := os.LookupEnv(k); !exists {
			_ = os.Setenv(k, v)
		}
	}
}
