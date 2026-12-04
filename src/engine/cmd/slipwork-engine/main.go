// Command slipwork-engine serves slipwork's engine to the desktop app:
// JSON-RPC 2.0 on stdin and stdout, one object per line (see package serve).
// The app starts it; it isn't meant to be run by hand. The installed package
// ships slipwork alone, linked as slipwork-engine; this command is the same
// engine, built on its own for development and its tests.
package main

import (
	"log"
	"os"

	"github.com/AndrewFarber/slipwork/src/engine/serve"
)

// version is set at build time with -ldflags "-X main.version=...".
var version = "dev"

func main() {
	if err := serve.Run(os.Args[1:], os.Stdin, version); err != nil {
		log.Printf("%s: %v", serve.Name, err)
		os.Exit(1)
	}
}
