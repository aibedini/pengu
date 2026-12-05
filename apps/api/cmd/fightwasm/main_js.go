//go:build js && wasm

package main

import (
	"encoding/json"
	"syscall/js"
)

func main() {
	js.Global().Set("penguVerify", js.FuncOf(func(_ js.Value, args []js.Value) any {
		if len(args) != 1 {
			return `{"error":"penguVerify takes one JSON string"}`
		}
		b, _ := json.Marshal(Verify(args[0].String()))
		return string(b)
	}))
	js.Global().Set("penguEngineReady", true)
	select {}
}
