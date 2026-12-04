package httpapi

import (
	"context"
	"net"
	"net/http"
	"strconv"
	"strings"
)

// ctxClientIPKey is distinct from ctxUserKey (0).
const ctxClientIPKey ctxKey = 1

// ParseTrustedProxies parses a list of CIDRs or bare IPs (from
// TRUSTED_PROXY_CIDRS). Invalid entries are skipped.
func ParseTrustedProxies(entries []string) []*net.IPNet {
	var out []*net.IPNet
	for _, e := range entries {
		e = strings.TrimSpace(e)
		if e == "" {
			continue
		}
		if !strings.Contains(e, "/") {
			if ip := net.ParseIP(e); ip != nil {
				bits := 32
				if ip.To4() == nil {
					bits = 128
				}
				e = e + "/" + strconv.Itoa(bits)
			}
		}
		if _, n, err := net.ParseCIDR(e); err == nil {
			out = append(out, n)
		}
	}
	return out
}

func ipTrusted(ip net.IP, trusted []*net.IPNet) bool {
	for _, n := range trusted {
		if n.Contains(ip) {
			return true
		}
	}
	return false
}

func remoteHost(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// resolveClientIP returns the real client IP. X-Forwarded-For is honoured
// only when the direct peer is a trusted proxy (e.g. Caddy on the compose
// network); the list is walked right-to-left and the first hop that is not
// itself a trusted proxy is the client. With no trusted proxies configured
// RemoteAddr is authoritative, so a client cannot spoof its IP.
func resolveClientIP(r *http.Request, trusted []*net.IPNet) string {
	peer := remoteHost(r)
	peerIP := net.ParseIP(peer)
	if len(trusted) == 0 || peerIP == nil || !ipTrusted(peerIP, trusted) {
		return peer
	}
	xff := r.Header.Values("X-Forwarded-For")
	var hops []string
	for _, v := range xff {
		for _, h := range strings.Split(v, ",") {
			if h = strings.TrimSpace(h); h != "" {
				hops = append(hops, h)
			}
		}
	}
	for i := len(hops) - 1; i >= 0; i-- {
		ip := net.ParseIP(hops[i])
		if ip == nil {
			return peer // malformed chain: fall back to the trusted peer
		}
		if !ipTrusted(ip, trusted) {
			return ip.String()
		}
	}
	return peer
}

// realIPMiddleware resolves the client IP once per request and stores it in
// the context for rate limiting and logging.
func (s *Server) realIPMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ip := resolveClientIP(r, s.trustedProxies)
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxClientIPKey, ip)))
	})
}

// clientIP returns the IP resolved by realIPMiddleware, or RemoteAddr when
// the middleware did not run (e.g. in unit tests).
func clientIP(r *http.Request) string {
	if ip, ok := r.Context().Value(ctxClientIPKey).(string); ok && ip != "" {
		return ip
	}
	return remoteHost(r)
}
