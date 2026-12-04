package httpapi

import (
	"context"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"
)

// leaderboardCacheTTL bounds how stale the public leaderboard may be.
// Rankings only change when the nightly fights settle, so a short TTL is
// invisible to players while turning N concurrent reads into one query.
const leaderboardCacheTTL = 30 * time.Second

// ttlCache is a small process-local read-through cache with request
// coalescing: concurrent misses for the same key run the loader once.
type ttlCache[V any] struct {
	ttl   time.Duration
	now   func() time.Time
	mu    sync.RWMutex
	items map[string]cacheItem[V]
	group singleflight.Group
}

type cacheItem[V any] struct {
	value   V
	expires time.Time
}

func newTTLCache[V any](ttl time.Duration) *ttlCache[V] {
	return &ttlCache[V]{ttl: ttl, now: time.Now, items: make(map[string]cacheItem[V])}
}

// Get returns the cached value for key or calls load. Errors are not
// cached. The loader runs with a context detached from the first caller's
// cancellation so one aborted request does not fail every waiter.
func (c *ttlCache[V]) Get(ctx context.Context, key string, load func(context.Context) (V, error)) (V, error) {
	c.mu.RLock()
	it, ok := c.items[key]
	c.mu.RUnlock()
	if ok && c.now().Before(it.expires) {
		return it.value, nil
	}
	v, err, _ := c.group.Do(key, func() (any, error) {
		lctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		defer cancel()
		val, err := load(lctx)
		if err != nil {
			return val, err
		}
		c.mu.Lock()
		// Drop expired entries opportunistically; the key space is tiny.
		now := c.now()
		for k, e := range c.items {
			if !now.Before(e.expires) {
				delete(c.items, k)
			}
		}
		c.items[key] = cacheItem[V]{value: val, expires: now.Add(c.ttl)}
		c.mu.Unlock()
		return val, nil
	})
	if err != nil {
		var zero V
		return zero, err
	}
	return v.(V), nil
}
