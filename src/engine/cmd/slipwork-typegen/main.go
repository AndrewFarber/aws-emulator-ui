// Command slipwork-typegen writes the TypeScript types of the engine's
// protocol to the file named by its argument. Run it with `just types`.
package main

import (
	"fmt"
	"os"

	"github.com/AndrewFarber/slipwork/src/engine/typegen"
	"github.com/AndrewFarber/slipwork/src/engine/wiring"
)

func main() {
	if len(os.Args) != 2 {
		fmt.Fprintln(os.Stderr, "usage: slipwork-typegen <output.ts>")
		os.Exit(2)
	}
	if err := run(os.Args[1]); err != nil {
		fmt.Fprintf(os.Stderr, "slipwork-typegen: %v\n", err)
		os.Exit(1)
	}
}

func run(output string) error {
	assembly := wiring.New("typegen", "")
	module, err := typegen.Generate(assembly.Router.Methods())
	if err != nil {
		return err
	}
	if err := os.WriteFile(output, []byte(module), 0o644); err != nil { //nolint:gosec // a source file, readable like the rest
		return fmt.Errorf("write %s: %w", output, err)
	}
	return nil
}
