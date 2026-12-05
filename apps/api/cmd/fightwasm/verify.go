// Command fightwasm is the fight engine compiled to WebAssembly, so a
// player's browser can re-run a night fight from its published inputs and
// check the server did not cheat. The pure logic lives in Verify (tested
// natively); main_js.go only wires it to JavaScript.
package main

import (
	"encoding/json"
	"strconv"

	"pengu/internal/fight"
)

// VerifyRequest is what GET /battle/fights/{id}/verify returns.
type VerifyRequest struct {
	FightID       string  `json:"fightId"`
	ConfigVersion string  `json:"configVersion"`
	Seed          string  `json:"seed"`
	SecretHash    *string `json:"secretHash"`
	Secret        *string `json:"secret"`
	PlayerA       string  `json:"playerA"`
	PlayerB       string  `json:"playerB"`
	Inputs        struct {
		Player   fight.Build `json:"player"`
		Opponent fight.Build `json:"opponent"`
	} `json:"inputs"`
}

// VerifyResult is the browser's own replay of the fight.
type VerifyResult struct {
	EngineVersion  string        `json:"engineVersion"`
	VersionMatches bool          `json:"versionMatches"`
	HashMatches    *bool         `json:"hashMatches"` // nil until the secret is revealed
	SeedMatches    *bool         `json:"seedMatches"`
	Result         string        `json:"result"` // from the PLAYER side
	Exchanges      int           `json:"exchanges"`
	HPA            int           `json:"hpA"`
	HPB            int           `json:"hpB"`
	Events         []fight.Event `json:"events"`
	Error          string        `json:"error,omitempty"`
}

// Verify replays a fight from its verification record.
func Verify(raw string) VerifyResult {
	out := VerifyResult{EngineVersion: fight.ConfigVersion}
	var req VerifyRequest
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		out.Error = "bad request: " + err.Error()
		return out
	}
	out.VersionMatches = req.ConfigVersion == fight.ConfigVersion
	seed, err := strconv.ParseInt(req.Seed, 10, 64)
	if err != nil {
		out.Error = "bad seed"
		return out
	}
	if req.Secret != nil && req.SecretHash != nil {
		h := fight.SecretHash(*req.Secret) == *req.SecretHash
		s := fight.Seed(*req.Secret, req.FightID, req.PlayerA, req.PlayerB) == seed
		out.HashMatches, out.SeedMatches = &h, &s
	}
	o := fight.Simulate(seed, req.Inputs.Player, req.Inputs.Opponent)
	out.Result, out.Exchanges, out.HPA, out.HPB, out.Events = o.Result, o.Exchanges, o.HPA, o.HPB, o.Events
	return out
}
