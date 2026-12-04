package httpapi

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestTTLCacheHitsAndExpiry(t *testing.T) {
	now := time.Unix(0, 0)
	c := newTTLCache[int](time.Minute)
	c.now = func() time.Time { return now }
	var calls int
	load := func(context.Context) (int, error) { calls++; return calls, nil }

	if v, _ := c.Get(context.Background(), "k", load); v != 1 {
		t.Fatalf("first get = %d, want 1", v)
	}
	if v, _ := c.Get(context.Background(), "k", load); v != 1 || calls != 1 {
		t.Fatalf("cached get = %d (calls %d), want 1 (1)", v, calls)
	}
	now = now.Add(2 * time.Minute)
	if v, _ := c.Get(context.Background(), "k", load); v != 2 {
		t.Fatalf("after expiry = %d, want 2", v)
	}
}

func TestTTLCacheDoesNotCacheErrors(t *testing.T) {
	c := newTTLCache[int](time.Minute)
	boom := errors.New("boom")
	if _, err := c.Get(context.Background(), "k", func(context.Context) (int, error) { return 0, boom }); !errors.Is(err, boom) {
		t.Fatalf("err = %v, want boom", err)
	}
	if v, err := c.Get(context.Background(), "k", func(context.Context) (int, error) { return 7, nil }); err != nil || v != 7 {
		t.Fatalf("got %d, %v; want 7, nil", v, err)
	}
}

func TestTTLCacheCoalescesConcurrentMisses(t *testing.T) {
	c := newTTLCache[int](time.Minute)
	var calls atomic.Int32
	release := make(chan struct{})
	load := func(context.Context) (int, error) {
		calls.Add(1)
		<-release
		return 1, nil
	}
	var wg sync.WaitGroup
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); _, _ = c.Get(context.Background(), "k", load) }()
	}
	time.Sleep(50 * time.Millisecond)
	close(release)
	wg.Wait()
	if n := calls.Load(); n != 1 {
		t.Fatalf("loader ran %d times, want 1", n)
	}
}
