// Package integrity groups accounts that look like one person and spots
// fighters who may be losing on purpose. Pure functions; the store and the
// night service feed them.
package integrity

import "sort"

// Link says two accounts are connected, and why.
type Link struct {
	A, B   string
	Reason string // REFERRAL, WALLET, IP
}

// Cluster is a group of two or more linked accounts.
type Cluster struct {
	ID      string // the smallest user id in the group, stable across rebuilds
	Members []string
	Reasons []string // sorted, unique
}

// MaxIPGroup: an IP shared by more accounts than this is a shared network
// (mobile carrier, café, school), not one person, so it links nobody.
const MaxIPGroup = 3

// IPLinks turns "accounts per IP" into links, skipping crowded IPs.
func IPLinks(usersByIP map[string][]string) []Link {
	var out []Link
	ips := make([]string, 0, len(usersByIP))
	for ip := range usersByIP {
		ips = append(ips, ip)
	}
	sort.Strings(ips)
	for _, ip := range ips {
		users := usersByIP[ip]
		if len(users) < 2 || len(users) > MaxIPGroup {
			continue
		}
		for _, u := range users[1:] {
			out = append(out, Link{A: users[0], B: u, Reason: "IP"})
		}
	}
	return out
}

// Build unions the links into clusters (union-find). Deterministic.
func Build(links []Link) []Cluster {
	parent := map[string]string{}
	var find func(string) string
	find = func(x string) string {
		p, ok := parent[x]
		if !ok {
			parent[x] = x
			return x
		}
		if p == x {
			return x
		}
		r := find(p)
		parent[x] = r
		return r
	}
	for _, l := range links {
		if l.A == l.B || l.A == "" || l.B == "" {
			continue
		}
		ra, rb := find(l.A), find(l.B)
		if ra == rb {
			continue
		}
		if ra < rb {
			parent[rb] = ra
		} else {
			parent[ra] = rb
		}
	}
	members := map[string][]string{}
	for x := range parent {
		r := find(x)
		members[r] = append(members[r], x)
	}
	reasons := map[string]map[string]bool{}
	for _, l := range links {
		if l.A == l.B || l.A == "" || l.B == "" {
			continue
		}
		r := find(l.A)
		if reasons[r] == nil {
			reasons[r] = map[string]bool{}
		}
		reasons[r][l.Reason] = true
	}
	var out []Cluster
	for root, ms := range members {
		if len(ms) < 2 {
			continue
		}
		sort.Strings(ms)
		c := Cluster{ID: ms[0], Members: ms}
		for r := range reasons[root] {
			c.Reasons = append(c.Reasons, r)
		}
		sort.Strings(c.Reasons)
		out = append(out, c)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out
}
