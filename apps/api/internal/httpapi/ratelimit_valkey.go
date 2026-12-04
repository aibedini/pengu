package httpapi

import (
	"context"
	"log"
	"net/http"
	"sync/atomic"
	"time"

	"github.com/redis/go-redis/v9"
)

// limiter is a per-key request budget. *RateLimiter is the process-local
// implementation; *SharedRateLimiter shares one budget across API replicas.
type limiter interface {
	Allow(key string) bool
}

// tokenBucketScript is the same token bucket as RateLimiter, evaluated
// atomically in Valkey/Redis. Time comes from the server (TIME) so replicas
// with skewed clocks agree. Returns 1 when allowed.
var tokenBucketScript = redis.NewScript(`
local rate = tonumber(ARGV[1])
local burst = tonumber(ARGV[2])
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local data = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local tokens = tonumber(data[1])
local ts = tonumber(data[2])
if tokens == nil or ts == nil then
  tokens = burst
  ts = now
end
local elapsed = now - ts
if elapsed < 0 then elapsed = 0 end
tokens = math.min(burst, tokens + elapsed * rate / 1000)
local allowed = 0
if tokens >= 1 then
  tokens = tokens - 1
  allowed = 1
end
redis.call('HSET', KEYS[1], 'tokens', tostring(tokens), 'ts', tostring(now))
redis.call('PEXPIRE', KEYS[1], math.ceil(burst / rate * 1000) + 1000)
return allowed
`)

// sharedLimiterTimeout bounds how long a request waits on Valkey before the
// local fallback decides.
const sharedLimiterTimeout = 50 * time.Millisecond

// SharedRateLimiter enforces one token bucket per key across all API
// replicas. If Valkey is unreachable it falls back to the process-local
// limiter (per-replica budget) rather than failing every request.
type SharedRateLimiter struct {
	client   redis.UniversalClient
	prefix   string
	rate     float64
	burst    float64
	fallback *RateLimiter
	failing  atomic.Bool
}

// NewSharedRateLimiter creates a shared limiter; prefix namespaces its keys.
func NewSharedRateLimiter(client redis.UniversalClient, prefix string, rate, burst float64) *SharedRateLimiter {
	return &SharedRateLimiter{
		client:   client,
		prefix:   "pengu:rl:" + prefix + ":",
		rate:     rate,
		burst:    burst,
		fallback: NewRateLimiter(rate, burst),
	}
}

// Allow reports whether one request for key may proceed.
func (l *SharedRateLimiter) Allow(key string) bool {
	ctx, cancel := context.WithTimeout(context.Background(), sharedLimiterTimeout)
	defer cancel()
	n, err := tokenBucketScript.Run(ctx, l.client, []string{l.prefix + key}, l.rate, l.burst).Int()
	if err != nil {
		if !l.failing.Swap(true) {
			log.Printf("ratelimit: valkey unavailable, using local fallback: %v", err)
		}
		return l.fallback.Allow(key)
	}
	if l.failing.Swap(false) {
		log.Printf("ratelimit: valkey reachable again")
	}
	return n == 1
}

// limitByIP returns middleware that rejects requests over l's per-IP budget
// with the contract's 429 error shape.
func limitByIP(l limiter) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !l.Allow(clientIP(r)) {
				writeError(w, http.StatusTooManyRequests, CodeRateLimited, "too many requests, slow down")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
