package main

import (
	"bufio"
	"encoding/json"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// TestRunAsSlipworkEngineServesTheEngine builds slipwork under the name
// slipwork-engine, as the package installs it, and checks it answers the
// engine's protocol on stdin and stdout instead of running a CLI command.
func TestRunAsSlipworkEngineServesTheEngine(t *testing.T) {
	binary := filepath.Join(t.TempDir(), "slipwork-engine")
	build := exec.Command("go", "build", "-o", binary, ".")
	if output, err := build.CombinedOutput(); err != nil {
		t.Fatalf("go build: %v\n%s", err, output)
	}

	engine := exec.Command(binary)
	engine.Env = append(engine.Environ(), "HOME="+t.TempDir())
	engine.Stdin = strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"engine.hello","params":{"protocol":1,"client":"engine_test"}}` + "\n")
	output, err := engine.Output()
	if err != nil {
		t.Fatalf("slipwork-engine: %v", err)
	}

	scanner := bufio.NewScanner(strings.NewReader(string(output)))
	if !scanner.Scan() {
		t.Fatalf("no reply on stdout; got %q", output)
	}
	var reply struct {
		ID     int             `json:"id"`
		Result json.RawMessage `json:"result"`
	}
	if err := json.Unmarshal(scanner.Bytes(), &reply); err != nil {
		t.Fatalf("reply %q isn't JSON-RPC: %v", scanner.Text(), err)
	}
	if reply.ID != 1 || len(reply.Result) == 0 {
		t.Errorf("reply = %s, want engine.hello's result for id 1", scanner.Text())
	}
}
