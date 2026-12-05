package main

import (
	"encoding/json"
	"strconv"
	"testing"

	"pengu/internal/fight"
)

func TestVerifyReplaysTheFight(t *testing.T) {
	secret := "night-secret"
	hash := fight.SecretHash(secret)
	a, b := fight.DefaultBuild("a"), fight.ArchetypeBuild("bruiser", [3]fight.Card{fight.CardRush, fight.CardRush, fight.CardGuard}, fight.TriggerSelfLow)
	seed := fight.Seed(secret, "fight-1", "user-a", "user-b")
	want := fight.Simulate(seed, a, b)

	req := map[string]any{
		"fightId": "fight-1", "configVersion": fight.ConfigVersion, "seed": strconv.FormatInt(seed, 10),
		"secret": secret, "secretHash": hash, "playerA": "user-a", "playerB": "user-b",
		"inputs": map[string]any{"player": a, "opponent": b},
	}
	raw, _ := json.Marshal(req)
	got := Verify(string(raw))
	if got.Error != "" || !got.VersionMatches || got.HashMatches == nil || !*got.HashMatches || !*got.SeedMatches {
		t.Fatalf("verify: %+v", got)
	}
	if got.Result != want.Result || got.Exchanges != want.Exchanges || len(got.Events) != len(want.Events) {
		t.Fatalf("replay differs: %+v vs %+v", got.Result, want.Result)
	}

	// A tampered seed is caught.
	req["seed"] = strconv.FormatInt(seed+1, 10)
	raw, _ = json.Marshal(req)
	if got := Verify(string(raw)); *got.SeedMatches {
		t.Fatal("tampered seed passed")
	}
	// Before the reveal there is nothing to check yet.
	delete(req, "secret")
	raw, _ = json.Marshal(req)
	if got := Verify(string(raw)); got.SeedMatches != nil {
		t.Fatal("seed check without a secret")
	}
}
