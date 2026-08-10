package httpapi

import (
	"testing"
	"time"
)

func TestRateLimiterBurstThenReject(t *testing.T) {
	rl := NewRateLimiter(1, 3) // 1 token/sec, burst of 3
	for i := 0; i < 3; i++ {
		if !rl.Allow("ip") {
			t.Fatalf("request %d within burst was rejected", i+1)
		}
	}
	if rl.Allow("ip") {
		t.Fatal("4th request beyond burst was allowed")
	}
}

func TestRateLimiterRefills(t *testing.T) {
	now := time.Now()
	rl := NewRateLimiter(10, 2) // 10 tokens/sec, burst 2
	rl.now = func() time.Time { return now }

	if !rl.Allow("ip") || !rl.Allow("ip") {
		t.Fatal("burst requests rejected")
	}
	if rl.Allow("ip") {
		t.Fatal("request beyond burst allowed")
	}

	now = now.Add(200 * time.Millisecond) // refills 2 tokens at 10/sec
	if !rl.Allow("ip") {
		t.Fatal("request after refill window rejected")
	}
}

func TestRateLimiterPerKeyIsolation(t *testing.T) {
	rl := NewRateLimiter(0.0001, 1)
	if !rl.Allow("ip-a") {
		t.Fatal("first request for ip-a rejected")
	}
	if rl.Allow("ip-a") {
		t.Fatal("second request for ip-a allowed")
	}
	if !rl.Allow("ip-b") {
		t.Fatal("first request for independent ip-b rejected")
	}
}

func TestRateLimiterCleanup(t *testing.T) {
	now := time.Now()
	rl := NewRateLimiter(1, 1)
	rl.now = func() time.Time { return now }

	rl.Allow("stale-ip")
	now = now.Add(10 * time.Minute)
	rl.Allow("fresh-ip")

	rl.cleanup(5 * time.Minute)
	if _, ok := rl.buckets["stale-ip"]; ok {
		t.Fatal("stale bucket survived cleanup")
	}
	if _, ok := rl.buckets["fresh-ip"]; !ok {
		t.Fatal("fresh bucket was removed by cleanup")
	}
}
