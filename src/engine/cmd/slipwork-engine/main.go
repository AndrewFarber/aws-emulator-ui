// Command slipwork-engine serves slipwork's engine to the desktop app:
// JSON-RPC 2.0 on stdin and stdout, one object per line. The app starts it;
// it isn't meant to be run by hand.
//
// It serves until stdin closes, which happens when the app quits or is
// killed, or until SIGINT or SIGTERM. Then it stops the instances it manages
// and exits. External instances keep running.
package main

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

	"github.com/AndrewFarber/slipwork/src/engine"
	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	"github.com/AndrewFarber/slipwork/src/engine/drivers/awsemulator"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/invoke"
	awsinvoke "github.com/AndrewFarber/slipwork/src/engine/invoke/aws"
	"github.com/AndrewFarber/slipwork/src/engine/rpc"
)

// version is set at build time with -ldflags "-X main.version=...".
var version = "dev"

// shutdownTimeout bounds stopping managed instances at exit.
const shutdownTimeout = 30 * time.Second

func main() {
	if err := run(os.Args[1:], os.Stdin); err != nil {
		log.Printf("slipwork-engine: %v", err)
		os.Exit(1)
	}
}

// run parses args, then serves the protocol on in and the real stdout.
func run(args []string, in io.Reader) error {
	flags := flag.NewFlagSet("slipwork-engine", flag.ContinueOnError)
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

	registry := instance.NewRegistry(awsemulator.NewDriver(*emulatorBin))
	observations := catalog.NewObservations()
	caller := invoke.NewCaller(registry, observations, awsinvoke.NewInvoker())
	eng := engine.New(version, registry, caller, observations)

	router := rpc.NewRouter()
	eng.Register(router)
	awsinvoke.RegisterTransfers(router, eng)

	serveErr := eng.Serve(ctx, router, in, protocolOut)
	if errors.Is(serveErr, context.Canceled) {
		// A signal is a normal way to stop.
		serveErr = nil
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()
	shutdownErr := registry.Shutdown(shutdownCtx)

	return errors.Join(serveErr, shutdownErr)
}
