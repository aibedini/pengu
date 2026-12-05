package config

import (
	"strings"
	"testing"
)

func TestProductionSecurityValidation(t *testing.T) {
	base := map[string]string{
		"APP_ENV":                "production",
		"DATABASE_URL":           "postgres://pengu:secret@postgres:5432/pengu?sslmode=disable",
		"SESSION_SECRET":         strings.Repeat("a", 32),
		"ADMIN_SESSION_SECRET":   strings.Repeat("b", 32),
		"ADMIN_WEBAUTHN_RP_ID":   "admin.example.com",
		"ADMIN_WEBAUTHN_ORIGINS": "https://admin.example.com",
	}

	tests := []struct {
		name  string
		key   string
		value string
	}{
		{name: "short player secret", key: "SESSION_SECRET", value: "too-short"},
		{name: "short admin secret", key: "ADMIN_SESSION_SECRET", value: "too-short"},
		{name: "shared session secret", key: "ADMIN_SESSION_SECRET", value: strings.Repeat("a", 32)},
		{name: "localhost rp id", key: "ADMIN_WEBAUTHN_RP_ID", value: "localhost"},
		{name: "http origin", key: "ADMIN_WEBAUTHN_ORIGINS", value: "http://admin.example.com"},
		{name: "localhost origin", key: "ADMIN_WEBAUTHN_ORIGINS", value: "https://localhost"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			for key, value := range base {
				t.Setenv(key, value)
			}
			t.Setenv(tt.key, tt.value)
			if _, err := Load(); err == nil {
				t.Fatal("expected insecure production configuration to fail")
			}
		})
	}
}

func TestProductionAcceptsSecureConfiguration(t *testing.T) {
	t.Setenv("APP_ENV", "production")
	t.Setenv("DATABASE_URL", "postgres://pengu:secret@postgres:5432/pengu?sslmode=disable")
	t.Setenv("SESSION_SECRET", strings.Repeat("a", 32))
	t.Setenv("ADMIN_SESSION_SECRET", strings.Repeat("b", 32))
	t.Setenv("ADMIN_WEBAUTHN_RP_ID", "admin.example.com")
	t.Setenv("ADMIN_WEBAUTHN_ORIGINS", "https://admin.example.com")
	if _, err := Load(); err != nil {
		t.Fatalf("secure production config rejected: %v", err)
	}
}
