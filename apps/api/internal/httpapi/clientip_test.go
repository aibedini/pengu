package httpapi

import (
	"net/http/httptest"
	"testing"
)

func TestResolveClientIP(t *testing.T) {
	trusted := ParseTrustedProxies([]string{"172.16.0.0/12", "10.0.0.1"})
	cases := []struct {
		name, remote, xff, want string
		trusted                 bool
	}{
		{"no trusted proxies ignores XFF", "203.0.113.9:1234", "1.2.3.4", "203.0.113.9", false},
		{"untrusted peer ignores XFF", "203.0.113.9:1234", "1.2.3.4", "203.0.113.9", true},
		{"trusted peer uses XFF", "172.18.0.5:1234", "198.51.100.7", "198.51.100.7", true},
		{"rightmost untrusted hop wins over spoofed left", "172.18.0.5:1234", "6.6.6.6, 198.51.100.7", "198.51.100.7", true},
		{"skips chained trusted hops", "172.18.0.5:1234", "198.51.100.7, 10.0.0.1", "198.51.100.7", true},
		{"trusted peer without XFF", "172.18.0.5:1234", "", "172.18.0.5", true},
		{"malformed hop falls back to peer", "172.18.0.5:1234", "not-an-ip", "172.18.0.5", true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := httptest.NewRequest("GET", "/", nil)
			r.RemoteAddr = tc.remote
			if tc.xff != "" {
				r.Header.Set("X-Forwarded-For", tc.xff)
			}
			tp := trusted
			if !tc.trusted {
				tp = nil
			}
			if got := resolveClientIP(r, tp); got != tc.want {
				t.Fatalf("got %q, want %q", got, tc.want)
			}
		})
	}
}
