package auth

import (
	"strings"
	"testing"
)

func TestHashPasswordAndVerify(t *testing.T) {
	hash, err := HashPassword("correct horse battery")
	if err != nil {
		t.Fatalf("HashPassword: %v", err)
	}
	if !strings.HasPrefix(hash, "$argon2id$v=") {
		t.Fatalf("hash has unexpected format: %q", hash)
	}
	if err := VerifyPassword(hash, "correct horse battery"); err != nil {
		t.Fatalf("VerifyPassword with correct password: %v", err)
	}
	if err := VerifyPassword(hash, "wrong password"); err != ErrHashMismatch {
		t.Fatalf("VerifyPassword with wrong password: got %v, want ErrHashMismatch", err)
	}
}

func TestHashPasswordUniqueSalts(t *testing.T) {
	h1, err := HashPassword("same password")
	if err != nil {
		t.Fatalf("HashPassword: %v", err)
	}
	h2, err := HashPassword("same password")
	if err != nil {
		t.Fatalf("HashPassword: %v", err)
	}
	if h1 == h2 {
		t.Fatal("two hashes of the same password are identical; salts must differ")
	}
}

func TestVerifyPasswordMalformed(t *testing.T) {
	for _, bad := range []string{
		"",
		"not-a-hash",
		"$argon2i$v=19$m=65536,t=3,p=2$c2FsdA$a2V5",
		"$argon2id$v=19$m=65536,t=3,p=2$!!!$a2V5",
	} {
		if err := VerifyPassword(bad, "pw"); err == nil || err == ErrHashMismatch {
			t.Fatalf("VerifyPassword(%q): got %v, want a format error", bad, err)
		}
	}
}

func TestGenerateSessionToken(t *testing.T) {
	tok1, err := GenerateSessionToken()
	if err != nil {
		t.Fatalf("GenerateSessionToken: %v", err)
	}
	tok2, err := GenerateSessionToken()
	if err != nil {
		t.Fatalf("GenerateSessionToken: %v", err)
	}
	// 32 bytes hex-encoded = 64 chars.
	if len(tok1) != 64 {
		t.Fatalf("token length: got %d, want 64", len(tok1))
	}
	if tok1 == tok2 {
		t.Fatal("two generated tokens are identical")
	}
}

func TestHashSessionToken(t *testing.T) {
	h1 := HashSessionToken("token-a")
	h2 := HashSessionToken("token-a")
	h3 := HashSessionToken("token-b")
	if h1 != h2 {
		t.Fatal("HashSessionToken is not deterministic")
	}
	if h1 == h3 {
		t.Fatal("different tokens produced the same hash")
	}
	if len(h1) != 64 {
		t.Fatalf("hash length: got %d, want 64 (sha256 hex)", len(h1))
	}
}
