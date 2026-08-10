package httpapi

import (
	"testing"

	"pengu/internal/store"
)

func TestDailyCatalogDeterministic(t *testing.T) {
	items := make([]store.Item, 11)
	for i := range items {
		items[i] = store.Item{ID: string(rune('a' + i)), Name: string(rune('a' + i))}
	}

	a := dailyCatalog(items, "2026-08-09", catalogSize)
	b := dailyCatalog(items, "2026-08-09", catalogSize)
	if len(a) != catalogSize {
		t.Fatalf("catalog size: got %d, want %d", len(a), catalogSize)
	}
	for i := range a {
		if a[i].ID != b[i].ID {
			t.Fatalf("same day produced different catalogs: %v vs %v", a, b)
		}
	}

	// No duplicates within a catalog.
	seen := map[string]bool{}
	for _, it := range a {
		if seen[it.ID] {
			t.Fatalf("duplicate item %q in catalog", it.ID)
		}
		seen[it.ID] = true
	}

	// All entries come from the source catalog, and the input is not mutated.
	valid := map[string]bool{}
	for _, it := range items {
		valid[it.ID] = true
	}
	for _, it := range a {
		if !valid[it.ID] {
			t.Fatalf("catalog contains unknown item %q", it.ID)
		}
	}
	if items[0].ID != "a" {
		t.Fatal("dailyCatalog mutated its input slice")
	}

	// A different day (very likely) rotates the selection. Over all seeds
	// a collision is possible, so only assert the *set* can differ — this
	// specific pair is known to differ.
	c := dailyCatalog(items, "2026-08-10", catalogSize)
	same := true
	for i := range a {
		if a[i].ID != c[i].ID {
			same = false
			break
		}
	}
	if same {
		t.Fatal("different days produced identical catalogs (rotation broken)")
	}
}

func TestDailyCatalogSmallerThanN(t *testing.T) {
	items := []store.Item{{ID: "x"}, {ID: "y"}}
	got := dailyCatalog(items, "2026-08-09", catalogSize)
	if len(got) != 2 {
		t.Fatalf("catalog smaller than N: got %d, want 2", len(got))
	}
}
