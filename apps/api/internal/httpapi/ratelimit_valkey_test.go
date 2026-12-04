package httpapi

import (
	"context"
	"os"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/redis/go-redis/v9"
)

func testValkey(t *testing.T) redis.UniversalClient {
	t.Helper()
	url := os.Getenv("PENGU_TEST_VALKEY_URL")
	if url == "" {
		t.Skip("PENGU_TEST_VALKEY_URL not set; skipping Valkey test")
	}
	opts, err := redis.ParseURL(url)
	if err != nil {
		t.Fatal(err)
	}
	c := redis.NewClient(opts)
	t.Cleanup(func() { _ = c.Close() })
	if err := c.FlushDB(context.Background()).Err(); err != nil {
		t.Fatalf("flush: %v", err)
	}
	return c
}

// Two "replicas" sharing one Valkey must share one budget.
func TestSharedRateLimiterAcrossReplicas(t *testing.T) {
	kv := testValkey(t)
	a := NewSharedRateLimiter(kv, "test", 0.001, 4)
	b := NewSharedRateLimiter(kv, "test", 0.001, 4)
	allowed := 0
	for i := 0; i < 6; i++ {
		l := a
		if i%2 == 1 {
			l = b
		}
		if l.Allow("1.2.3.4") {
			allowed++
		}
	}
	if allowed != 4 {
		t.Fatalf("allowed %d across replicas, want burst 4", allowed)
	}
	if !a.Allow("5.6.7.8") {
		t.Fatal("other key must have its own bucket")
	}
}

func TestSharedRateLimiterIsAtomic(t *testing.T) {
	kv := testValkey(t)
	l := NewSharedRateLimiter(kv, "race", 0.001, 10)
	var ok atomic.Int32
	var wg sync.WaitGroup
	for i := 0; i < 50; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if l.Allow("k") {
				ok.Add(1)
			}
		}()
	}
	wg.Wait()
	if n := ok.Load(); n != 10 {
		t.Fatalf("allowed %d of 50 concurrent, want exactly 10", n)
	}
}

// With Valkey down, requests are still limited by the local fallback.
func TestSharedRateLimiterFallsBackWhenUnavailable(t *testing.T) {
	kv := redis.NewClient(&redis.Options{Addr: "127.0.0.1:1", MaxRetries: -1})
	t.Cleanup(func() { _ = kv.Close() })
	l := NewSharedRateLimiter(kv, "down", 0.001, 2)
	got := []bool{l.Allow("k"), l.Allow("k"), l.Allow("k")}
	if !got[0] || !got[1] || got[2] {
		t.Fatalf("fallback allowed %v, want [true true false]", got)
	}
}
