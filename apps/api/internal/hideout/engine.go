package hideout

import "time"

// Stock is a resource amount per key, in milli-units.
type Stock map[string]int64

// Accrue returns stock advanced from `from` to `to` at the given hourly
// production, clamped to capMilli per resource. Resources already above the
// cap (e.g. after the warehouse shrank) are kept but do not grow. Time never
// runs backwards: to <= from returns a copy unchanged.
//
// Integer arithmetic truncates below one milli-unit per call, so splitting
// an interval loses at most 0.001 of a resource per split: negligible, and
// never in the player's favour.
func Accrue(stock Stock, perHour map[string]int64, capMilli int64, from, to time.Time) Stock {
	out := Stock{}
	for k, v := range stock {
		out[k] = v
	}
	ms := to.Sub(from).Milliseconds()
	if ms <= 0 {
		return out
	}
	for _, r := range AllResources {
		cur := out[r]
		if cur >= capMilli {
			continue
		}
		// perHour units/h * 1000 milli/unit / 3_600_000 ms/h = perHour/3600 milli/ms
		gain := perHour[r] * ms / 3600
		if cur+gain > capMilli {
			out[r] = capMilli
		} else {
			out[r] = cur + gain
		}
	}
	// Know-how has no cap.
	out[Knowhow] += perHour[Knowhow] * ms / 3600
	return out
}

// CanAfford reports whether stock (milli) covers cost (whole units).
func CanAfford(stock Stock, cost Cost) bool {
	for r, units := range cost {
		if stock[r] < units*Milli {
			return false
		}
	}
	return true
}

// Pay returns stock minus cost. Callers check CanAfford first.
func Pay(stock Stock, cost Cost) Stock {
	out := Stock{}
	for k, v := range stock {
		out[k] = v
	}
	for r, units := range cost {
		out[r] -= units * Milli
	}
	return out
}
