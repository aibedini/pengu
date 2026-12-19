// Command vapid prints a new key pair for browser push (VAPID_PUBLIC_KEY
// and VAPID_PRIVATE_KEY). Run it once and keep the keys: changing them
// cuts off every browser that already subscribed.
package main

import (
	"fmt"
	"log"

	webpush "github.com/SherClockHolmes/webpush-go"
)

func main() {
	priv, pub, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("VAPID_PUBLIC_KEY=%s\nVAPID_PRIVATE_KEY=%s\n", pub, priv)
}
