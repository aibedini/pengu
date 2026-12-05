package httpapi

import (
	"testing"
	"time"

	"pengu/internal/store"
)

func TestLoadoutLockedAt(t *testing.T) {
	utc := time.UTC
	localZone, err := time.LoadLocation("Asia/Kathmandu") // UTC+5:45, exercises a non-UTC offset.
	if err != nil {
		t.Fatalf("load tz: %v", err)
	}

	at := func(loc *time.Location, y int, mon time.Month, d, h, m, s int) time.Time {
		return time.Date(y, mon, d, h, m, s, 0, loc)
	}

	cases := []struct {
		name      string
		now       time.Time
		loc       *time.Location
		lockTime  string
		fightTime string
		lockRow   bool
		want      bool
	}{
		// Default window: 23:55 -> 00:00 (next day), game tz UTC.
		{"just before lock", at(utc, 2026, 8, 9, 23, 54, 59), utc, "23:55", "00:00", false, false},
		{"exactly at lock time", at(utc, 2026, 8, 9, 23, 55, 0), utc, "23:55", "00:00", false, true},
		{"inside window", at(utc, 2026, 8, 9, 23, 59, 30), utc, "23:55", "00:00", false, true},
		{"exactly at fight time unlocks", at(utc, 2026, 8, 10, 0, 0, 0), utc, "23:55", "00:00", false, false},
		{"after fight time", at(utc, 2026, 8, 10, 0, 30, 0), utc, "23:55", "00:00", false, false},
		{"morning same day", at(utc, 2026, 8, 9, 9, 0, 0), utc, "23:55", "00:00", false, false},

		// Same window in a non-UTC timezone with a fractional-hour offset.
		{"local zone before lock", at(localZone, 2026, 8, 9, 23, 54, 59), localZone, "23:55", "00:00", false, false},
		{"local zone inside window", at(localZone, 2026, 8, 9, 23, 56, 0), localZone, "23:55", "00:00", false, true},
		{"local zone at fight time", at(localZone, 2026, 8, 10, 0, 0, 0), localZone, "23:55", "00:00", false, false},
		// The same instant as "local zone inside window", expressed in UTC.
		{"utc view of local window", at(utc, 2026, 8, 9, 18, 11, 0), localZone, "23:55", "00:00", false, true},

		// Window that does not cross midnight (lock < fight same day).
		{"same-day window before", at(utc, 2026, 8, 9, 20, 59, 0), utc, "21:00", "22:00", false, false},
		{"same-day window inside", at(utc, 2026, 8, 9, 21, 30, 0), utc, "21:00", "22:00", false, true},
		{"same-day window at end", at(utc, 2026, 8, 9, 22, 0, 0), utc, "21:00", "22:00", false, false},

		// A loadout_locks row for today locks regardless of the clock.
		{"lock row locks in the morning", at(utc, 2026, 8, 9, 9, 0, 0), utc, "23:55", "00:00", true, true},
		{"lock row locks inside window too", at(utc, 2026, 8, 9, 23, 56, 0), utc, "23:55", "00:00", true, true},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := loadoutLockedAt(tc.now, tc.loc, tc.lockTime, tc.fightTime, tc.lockRow)
			if err != nil {
				t.Fatalf("loadoutLockedAt: %v", err)
			}
			if got != tc.want {
				t.Fatalf("loadoutLockedAt(%s) = %v, want %v", tc.now, got, tc.want)
			}
		})
	}
}

func TestLoadoutLockedAtInvalidConfig(t *testing.T) {
	if _, err := loadoutLockedAt(time.Now(), time.UTC, "25:99", "00:00", false); err == nil {
		t.Fatal("invalid lock time accepted")
	}
	if _, err := loadoutLockedAt(time.Now(), time.UTC, "23:55", "noon", false); err == nil {
		t.Fatal("invalid fight time accepted")
	}
}

func TestParseHHMM(t *testing.T) {
	valid := map[string][2]int{"00:00": {0, 0}, "23:55": {23, 55}, "09:05": {9, 5}}
	for in, want := range valid {
		h, m, err := parseHHMM(in)
		if err != nil || h != want[0] || m != want[1] {
			t.Fatalf("parseHHMM(%q) = %d,%d,%v; want %d,%d,nil", in, h, m, err, want[0], want[1])
		}
	}
	for _, bad := range []string{"", "2355", "23:5", "3:55", "24:00", "23:60", "ab:cd", "23:55:00"} {
		if _, _, err := parseHHMM(bad); err == nil {
			t.Fatalf("parseHHMM(%q) unexpectedly succeeded", bad)
		}
	}
}

func TestEffectiveStats(t *testing.T) {
	base := store.PlayerStats{
		Level: 3, XP: 120,
		Power: store.BaseStat, Guard: store.BaseStat, Speed: store.BaseStat, Tactics: store.BaseStat,
	}
	helm := store.Item{Slot: store.SlotHead, BasePower: 2, BaseGuard: 3, BaseSpeed: 0, BaseTactics: 1}
	mail := store.Item{Slot: store.SlotBody, BasePower: 1, BaseGuard: 4, BaseSpeed: 1, BaseTactics: 0}

	// No equipment: effective == base, rating is the plain sum.
	got := effectiveStats(base, nil)
	if got.Power != 5 || got.Guard != 5 || got.Speed != 5 || got.Tactics != 5 {
		t.Fatalf("unequipped stats: %+v", got)
	}
	if got.CombatRating != 20 {
		t.Fatalf("unequipped combat rating: got %d, want 20", got.CombatRating)
	}
	if got.Level != 3 || got.XP != 120 {
		t.Fatalf("level/xp not carried through: %+v", got)
	}

	// Two items: bonuses stack into stats and combat rating.
	got = effectiveStats(base, []store.Item{helm, mail})
	if got.Power != 8 || got.Guard != 12 || got.Speed != 6 || got.Tactics != 6 {
		t.Fatalf("equipped stats: %+v", got)
	}
	if want := store.CombatRating(8, 12, 6, 6); got.CombatRating != want {
		t.Fatalf("equipped combat rating: got %d, want %d", got.CombatRating, want)
	}
}

func TestIsUUID(t *testing.T) {
	if !isUUID("35b74d92-895c-41de-92b4-30f6e4c70317") {
		t.Fatal("valid uuid rejected")
	}
	for _, bad := range []string{"", "not-a-uuid", "35b74d92895c41de92b430f6e4c70317", "35b74d92-895c-41de-92b4-30f6e4c7031z"} {
		if isUUID(bad) {
			t.Fatalf("isUUID(%q) unexpectedly true", bad)
		}
	}
}
