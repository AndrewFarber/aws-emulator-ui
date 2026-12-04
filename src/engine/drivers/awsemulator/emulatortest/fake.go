//go:build unix

// The fake emulator is a shell script, and the tests use Unix signals.

// Package emulatortest provides a fake aws-emulator for tests: the test
// binary itself, re-run with an environment variable, behind a small script
// that takes the real emulator's arguments.
//
// A package using it calls MaybeRunFake first thing in its TestMain.
package emulatortest

import (
	"fmt"
	"net"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"
)

const roleEnv = "SLIPWORK_FAKE_EMULATOR"

// FakeVersion is the version the fake reports for --version.
const FakeVersion = "0.0.0-fake"

// held keeps the fake's listener referenced; Go closes an unreferenced one
// when it is garbage collected.
var held net.Listener

// Options shape the fake's behavior.
type Options struct {
	// ExitCode, if non-zero, makes the fake exit with it after ExitAfter,
	// instead of running until signalled.
	ExitCode  int
	ExitAfter time.Duration
	// NoListen keeps the fake from binding its port, like an emulator that
	// failed to start.
	NoListen bool
	// TermDelay is how long the fake takes to shut down after SIGTERM.
	TermDelay time.Duration
	// HoldStdout starts a grandchild in its own session that keeps stdout
	// open after the fake exits, like a helper that escaped the process group.
	HoldStdout bool
}

// Script writes an executable that runs the fake with opts and returns its
// path. Pass it as the emulator binary.
func Script(t *testing.T, opts Options) string {
	t.Helper()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	env := fmt.Sprintf("%s=fake SLIPWORK_FAKE_EXIT=%d SLIPWORK_FAKE_EXIT_AFTER=%s SLIPWORK_FAKE_NOLISTEN=%t SLIPWORK_FAKE_TERM_DELAY=%s SLIPWORK_FAKE_HOLD=%t",
		roleEnv, opts.ExitCode, opts.ExitAfter, opts.NoListen, opts.TermDelay, opts.HoldStdout)
	body := fmt.Sprintf("#!/bin/sh\n%s exec %q -test.run=^$ -- \"$@\"\n", env, self)
	path := filepath.Join(t.TempDir(), "aws-emulator")
	if err := os.WriteFile(path, []byte(body), 0o700); err != nil { //nolint:gosec // the script must be executable
		t.Fatal(err)
	}
	return path
}

// MaybeRunFake turns the process into the fake emulator when it was started by
// a Script, and never returns then. Otherwise it does nothing.
func MaybeRunFake() {
	switch os.Getenv(roleEnv) {
	case "fake":
		runFake()
	case "holder":
		time.Sleep(time.Minute)
		os.Exit(0)
	}
}

func runFake() {
	var args []string
	for i, a := range os.Args {
		if a == "--" {
			args = os.Args[i+1:]
			break
		}
	}
	// Like the real emulator, --version prints the version and exits.
	if slices.Contains(args, "--version") {
		fmt.Printf("Version: %s\nRelease date: 2026.01.01\n", FakeVersion)
		os.Exit(0)
	}

	port := ""
	for i := 0; i+1 < len(args); i++ {
		if args[i] == "-p" {
			port = args[i+1]
		}
	}
	fmt.Printf("fake emulator %s\n", strings.Join(args, " "))
	fmt.Fprintf(os.Stderr, "telemetry=%s\n", os.Getenv("EMULATOR_TELEMETRY"))

	if os.Getenv("SLIPWORK_FAKE_HOLD") == "true" {
		holder := exec.Command(os.Args[0]) //nolint:gosec // re-runs this test binary
		holder.Env = append(os.Environ(), roleEnv+"=holder")
		holder.Stdout = os.Stdout
		holder.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
		if err := holder.Start(); err != nil {
			fmt.Printf("holder: %v\n", err)
			os.Exit(2)
		}
		fmt.Printf("holder pid %d\n", holder.Process.Pid)
	}

	// The listener stays open until the process exits, like a real emulator's.
	if os.Getenv("SLIPWORK_FAKE_NOLISTEN") != "true" {
		var err error
		if held, err = net.Listen("tcp", "127.0.0.1:"+port); err != nil {
			fmt.Printf("listen: %v\n", err)
			os.Exit(1)
		}
	}

	if code, _ := strconv.Atoi(os.Getenv("SLIPWORK_FAKE_EXIT")); code != 0 {
		after, _ := time.ParseDuration(os.Getenv("SLIPWORK_FAKE_EXIT_AFTER"))
		time.Sleep(after)
		closeHeld()
		os.Exit(code)
	}

	term := make(chan os.Signal, 1)
	signal.Notify(term, syscall.SIGTERM)
	<-term
	fmt.Println("got TERM")
	delay, _ := time.ParseDuration(os.Getenv("SLIPWORK_FAKE_TERM_DELAY"))
	time.Sleep(delay)
	fmt.Println("clean exit")
	closeHeld()
	os.Exit(0)
}

// closeHeld closes the fake's listener before it exits.
func closeHeld() {
	if held != nil {
		_ = held.Close()
	}
}
