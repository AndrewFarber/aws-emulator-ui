package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/AndrewFarber/slipwork/src/engine/instance"
)

// writeRunFolder makes ~/.aws/emulator/<port> with a config, as a running
// emulator does. Nothing answers on the port, so the instance is unhealthy.
func writeRunFolder(t *testing.T, home, port string) {
	t.Helper()
	dir := filepath.Join(home, ".aws", "emulator", port)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "config"), []byte("[default]\n"), 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestPickInstanceByIDPortOrEnvironment(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	writeRunFolder(t, home, "9441")
	ctx := context.Background()

	byID, err := pickInstance(ctx, newRegistry(""), "aws-emulator:9441")
	if err != nil || byID.ID() != "aws-emulator:9441" {
		t.Errorf("by ID: %v, %v", byID, err)
	}

	byPort, err := pickInstance(ctx, newRegistry(""), "9441")
	if err != nil || byPort.ID() != "aws-emulator:9441" {
		t.Errorf("by port: %v, %v", byPort, err)
	}

	t.Setenv(instanceEnv, "9442")
	fromEnvironment, err := pickInstance(ctx, newRegistry(""), "")
	if err != nil || fromEnvironment.ID() != "aws-emulator:9442" {
		t.Errorf("from %s: %v, %v", instanceEnv, fromEnvironment, err)
	}
	if fromEnvironment.Ownership() != instance.External {
		t.Errorf("a named instance is %s, want external", fromEnvironment.Ownership())
	}
}

func TestPickInstanceWithNothingRunningExplainsWhatToDo(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv(instanceEnv, "")
	writeRunFolder(t, home, "9443") // found, but nothing answers

	_, err := pickInstance(context.Background(), newRegistry(""), "")

	if err == nil || !strings.Contains(err.Error(), "slipwork start") {
		t.Errorf("err = %v, want advice to run slipwork start", err)
	}
}

func TestPickInstanceRefusesAMalformedChoice(t *testing.T) {
	t.Setenv("HOME", t.TempDir())

	_, err := pickInstance(context.Background(), newRegistry(""), "aws emulator")

	if exitCode(err) != exitUsage {
		t.Errorf("err = %v (exit %d), want bad usage", err, exitCode(err))
	}
}
