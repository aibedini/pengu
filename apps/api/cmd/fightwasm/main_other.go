//go:build !(js && wasm)

package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
)

// Natively the command reads one verification record on stdin and prints
// the replay, which is handy for checking a fight from a terminal.
func main() {
	raw, err := io.ReadAll(os.Stdin)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	b, _ := json.MarshalIndent(Verify(string(raw)), "", "  ")
	fmt.Println(string(b))
}
