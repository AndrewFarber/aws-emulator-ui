//go:build unix

// The fake emulator is a shell script, and the test checks processes with
// Unix signals.

package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/AndrewFarber/slipwork/src/engine/drivers/awsemulator/emulatortest"
)

func TestMain(m *testing.M) {
	emulatortest.MaybeRunFake()
	os.Exit(m.Run())
}

// waitTime bounds every wait in this test.
const waitTime = 30 * time.Second

func sparePort(t *testing.T) int {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := listener.Addr().(*net.TCPAddr).Port
	_ = listener.Close()
	return port
}

// buildEngine compiles slipwork-engine into a temporary folder.
func buildEngine(t *testing.T) string {
	t.Helper()
	binary := filepath.Join(t.TempDir(), "slipwork-engine")
	build := exec.Command("go", "build", "-o", binary, ".")
	if output, err := build.CombinedOutput(); err != nil {
		t.Fatalf("go build: %v\n%s", err, output)
	}
	return binary
}

// startFake runs a fake emulator directly, the way a person would start one
// in a terminal, and waits until it listens.
func startFake(t *testing.T, script string, port int) *exec.Cmd {
	t.Helper()
	fake := exec.Command(script, "-p", strconv.Itoa(port), "--telemetry", "off")
	if err := fake.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_ = fake.Process.Kill()
		_ = fake.Wait()
	})

	address := net.JoinHostPort("127.0.0.1", strconv.Itoa(port))
	deadline := time.Now().Add(waitTime)
	for time.Now().Before(deadline) {
		conn, err := net.DialTimeout("tcp", address, 100*time.Millisecond)
		if err == nil {
			_ = conn.Close()
			return fake
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("the fake never listened on %d", port)
	return nil
}

// processExists reports whether a process with the PID exists.
func processExists(pid int) bool {
	err := syscall.Kill(pid, syscall.Signal(0))
	return err == nil || errors.Is(err, syscall.EPERM)
}

// engineClient talks to a running slipwork-engine.
type engineClient struct {
	t      *testing.T
	stdin  io.WriteCloser
	lines  chan string
	nextID int
}

func (c *engineClient) request(method string, params any) map[string]any {
	c.t.Helper()
	c.nextID++
	encoded, err := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": c.nextID, "method": method, "params": params})
	if err != nil {
		c.t.Fatal(err)
	}
	if _, err := c.stdin.Write(append(encoded, '\n')); err != nil {
		c.t.Fatal(err)
	}
	for {
		select {
		case line := <-c.lines:
			var message map[string]any
			if err := json.Unmarshal([]byte(line), &message); err != nil {
				c.t.Fatalf("stdout carried a line that isn't JSON: %q", line)
			}
			if message["id"] != float64(c.nextID) {
				continue
			}
			if message["error"] != nil {
				c.t.Fatalf("%s: %v", method, message["error"])
			}
			return message
		case <-time.After(waitTime):
			c.t.Fatalf("no response to %s", method)
		}
	}
}

// The Phase 1 check for step 5: closing the engine's stdin stops the
// instance it manages and leaves the external one running.
func TestClosingStdinStopsManagedInstancesOnly(t *testing.T) {
	binary := buildEngine(t)
	script := emulatortest.Script(t, emulatortest.Options{})
	home := t.TempDir()

	engine := exec.Command(binary, "--aws-emulator-bin", script)
	engine.Env = append(os.Environ(), "HOME="+home)
	var stderr bytes.Buffer
	engine.Stderr = &stderr
	stdin, err := engine.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	stdout, err := engine.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := engine.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = engine.Process.Kill() })

	lines := make(chan string, 64)
	go func() {
		scanner := bufio.NewScanner(stdout)
		for scanner.Scan() {
			lines <- scanner.Text()
		}
	}()
	client := &engineClient{t: t, stdin: stdin, lines: lines}

	client.request("engine.hello", map[string]any{"protocol": 1, "client": "main_test"})

	externalPort := sparePort(t)
	external := startFake(t, script, externalPort)
	client.request("instances.attach", map[string]any{"product": "aws-emulator", "port": externalPort})

	started := client.request("instances.start", map[string]any{"product": "aws-emulator", "port": sparePort(t)})
	process := started["result"].(map[string]any)["process"].(map[string]any)
	managedPID := int(process["pid"].(float64))
	if !processExists(managedPID) {
		t.Fatalf("the managed instance (pid %d) isn't running after start", managedPID)
	}

	if err := stdin.Close(); err != nil {
		t.Fatal(err)
	}
	exited := make(chan error, 1)
	go func() { exited <- engine.Wait() }()
	select {
	case err := <-exited:
		if err != nil {
			t.Fatalf("engine exited with %v\nstderr:\n%s", err, stderr.String())
		}
	case <-time.After(waitTime):
		t.Fatal("the engine didn't exit after its stdin closed")
	}

	if processExists(managedPID) {
		t.Errorf("the managed instance (pid %d) still runs after the engine exited", managedPID)
	}
	if !processExists(external.Process.Pid) {
		t.Error("the engine stopped the external instance")
	}
	if !strings.Contains(stderr.String(), `hello from "main_test"`) {
		t.Errorf("the engine's log didn't reach stderr:\n%s", stderr.String())
	}
}

func TestVersionFlagPrintsTheVersion(t *testing.T) {
	output, err := exec.Command(buildEngine(t), "--version").Output()
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.TrimSpace(string(output)); got != version {
		t.Errorf("--version printed %q, want %q", got, version)
	}
}
