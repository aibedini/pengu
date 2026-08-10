// Package auth provides password hashing (argon2id) and opaque session
// token generation/hashing for the PENGU API.
package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
	"strings"

	"golang.org/x/crypto/argon2"
)

// Argon2id parameters. memory is in KiB (64 MiB), per OWASP recommendations.
const (
	argonTime    = 3
	argonMemory  = 64 * 1024
	argonThreads = 2
	argonKeyLen  = 32
	saltLen      = 16
)

// ErrHashMismatch is returned by VerifyPassword when the password does not
// match the stored hash.
var ErrHashMismatch = errors.New("auth: password does not match")

// HashPassword derives an argon2id hash of password and returns it in the
// standard encoded form:
// $argon2id$v=19$m=<memory>,t=<time>,p=<threads>$<salt-b64>$<key-b64>
func HashPassword(password string) (string, error) {
	salt := make([]byte, saltLen)
	if _, err := rand.Read(salt); err != nil {
		return "", fmt.Errorf("auth: generate salt: %w", err)
	}
	key := argon2.IDKey([]byte(password), salt, argonTime, argonMemory, argonThreads, argonKeyLen)
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s",
		argon2.Version, argonMemory, argonTime, argonThreads,
		base64.RawStdEncoding.EncodeToString(salt),
		base64.RawStdEncoding.EncodeToString(key)), nil
}

// VerifyPassword checks password against an encoded argon2id hash produced
// by HashPassword. It returns nil on match and ErrHashMismatch otherwise.
func VerifyPassword(encoded, password string) error {
	parts := strings.Split(encoded, "$")
	// ["", "argon2id", "v=19", "m=...,t=...,p=...", salt, key]
	if len(parts) != 6 || parts[1] != "argon2id" {
		return fmt.Errorf("auth: invalid hash format")
	}
	if !strings.HasPrefix(parts[2], "v=") {
		return fmt.Errorf("auth: invalid hash version")
	}
	params := strings.Split(parts[3], ",")
	if len(params) != 3 {
		return fmt.Errorf("auth: invalid hash parameters")
	}
	var memory, time uint32
	var threads uint8
	for _, p := range params {
		k, v, ok := strings.Cut(p, "=")
		if !ok {
			return fmt.Errorf("auth: invalid hash parameters")
		}
		n, err := strconv.ParseUint(v, 10, 32)
		if err != nil {
			return fmt.Errorf("auth: invalid hash parameters")
		}
		switch k {
		case "m":
			memory = uint32(n)
		case "t":
			time = uint32(n)
		case "p":
			threads = uint8(n)
		default:
			return fmt.Errorf("auth: unknown hash parameter %q", k)
		}
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil {
		return fmt.Errorf("auth: invalid salt encoding")
	}
	want, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil {
		return fmt.Errorf("auth: invalid key encoding")
	}
	got := argon2.IDKey([]byte(password), salt, time, memory, threads, uint32(len(want)))
	if subtle.ConstantTimeCompare(got, want) != 1 {
		return ErrHashMismatch
	}
	return nil
}

// SessionTokenLength is the number of random bytes in a session token.
const SessionTokenLength = 32

// GenerateSessionToken returns a new opaque session token: 32 bytes from
// crypto/rand, hex-encoded (64 chars) for safe transport in cookies.
func GenerateSessionToken() (string, error) {
	b := make([]byte, SessionTokenLength)
	if _, err := rand.Read(b); err != nil {
		return "", fmt.Errorf("auth: generate session token: %w", err)
	}
	return hex.EncodeToString(b), nil
}

// HashSessionToken returns the SHA-256 hash of a session token as hex.
// Only the hash is stored in the database, so a DB leak does not leak
// usable session tokens.
func HashSessionToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}
