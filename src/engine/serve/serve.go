// Package serve runs slipwork's engine for the desktop app: JSON-RPC 2.0 on
// stdin and stdout, one object per line. Both slipwork-engine's own command
// and slipwork, when it's run under the name slipwork-engine, call Run.
//
// It serves until stdin closes, which happens when the app quits or is
// killed, or until SIGINT or SIGTERM. Then it stops the instances it manages
// and exits. External instances keep running.
package serve

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/AndrewFarber/slipwork/src/engine/wiring"
)

// Name is the command name the engine is run under.
const Name = "slipwork-engine"

// shutdownTimeout bounds stopping managed instances at exit.
const shutdownTimeout = 30 * time.Second

// Run parses args, then serves the protocol on in and the real stdout.
func Run(args []string, in io.Reader, version string) error {
	flags := flag.NewFlagSet(Name, flag.ContinueOnError)
	emulatorBin := flags.String("aws-emulator-bin", "", "aws-emulator binary to run (default: aws-emulator on PATH)")
	showVersion := flags.Bool("version", false, "print the version and exit")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if *showVersion {
		fmt.Println(version)
		return nil
	}

	// The protocol owns stdout. Point os.Stdout at stderr, so a stray print
	// anywhere lands in the app's log instead of corrupting the protocol.
	protocolOut := os.Stdout
	os.Stdout = os.Stderr
	log.SetOutput(os.Stderr)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	assembly := wiring.New(version, *emulatorBin)

	serveErr := assembly.Engine.Serve(ctx, assembly.Router, in, protocolOut)
	if errors.Is(serveErr, context.Canceled) {
		// A signal is a normal way to stop.
		serveErr = nil
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()
	shutdownErr := assembly.Registry.Shutdown(shutdownCtx)

	return errors.Join(serveErr, shutdownErr)
}
