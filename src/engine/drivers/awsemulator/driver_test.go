//go:build unix

// The fake emulator is a shell script, and the tests use Unix signals.

package awsemulator

import (
	"context"
	"errors"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"syscall"
	"testing"
	"time"

	"github.com/AndrewFarber/slipwork/src/engine/drivers/awsemulator/emulatortest"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
)

// isolateHome points the run folders at a temporary home, so tests never
// read or write the real ~/.aws/emulator.
func isolateHome(t *testing.T) string {
	t.Helper()
	home := t.TempDir()
	t.Setenv("HOME", home)
	return home
}

// startExternal runs a fake emulator outside any driver, the way a person
// running aws-emulator in a terminal would, and waits until it listens.
func startExternal(t *testing.T, port int) *exec.Cmd {
	t.Helper()
	cmd := exec.Command(fakeEmulator(t), "-p", strconv.Itoa(port), "--telemetry", "off")
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
	})

	address := net.JoinHostPort("127.0.0.1", strconv.Itoa(port))
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		conn, err := net.DialTimeout("tcp", address, 100*time.Millisecond)
		if err == nil {
			_ = conn.Close()
			return cmd
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("the external fake never listened on %d", port)
	return nil
}

// alive reports whether the process still exists.
func alive(cmd *exec.Cmd) bool {
	return cmd.Process.Signal(syscall.Signal(0)) == nil
}

func TestParseVersion(t *testing.T) {
	output := "Version: 1.0.1036\nRelease date: 2026.12.03\nCommit: 30f4cb83\n"
	if got := parseVersion(output); got != "1.0.1036" {
		t.Errorf("parseVersion = %q, want 1.0.1036", got)
	}
	if got := parseVersion("no version here\n"); got != "" {
		t.Errorf("parseVersion without a version line = %q, want empty", got)
	}
}

func TestStartedInstanceIsManagedWithAKnownRelease(t *testing.T) {
	isolateHome(t)
	driver := NewDriver(fakeEmulator(t))
	ctx := context.Background()

	started, err := driver.Start(ctx, instance.Spec{Port: freePort(t)})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = started.Stop(context.Background()) })

	status := started.Status(ctx)
	if status.Ownership != instance.Managed {
		t.Errorf("ownership = %s, want managed", status.Ownership)
	}
	if status.ReleaseBasis != instance.Known || status.Release.Version != emulatortest.FakeVersion {
		t.Errorf("release = %+v (%s), want version %s, known", status.Release, status.ReleaseBasis, emulatortest.FakeVersion)
	}
	if status.Process == nil || !status.Process.Active() {
		t.Errorf("process = %+v, want an active process", status.Process)
	}
	if started.Logs() == nil {
		t.Error("a managed instance has no logs")
	}
}

func TestAttachedInstanceIsExternalWithAnUnknownRelease(t *testing.T) {
	isolateHome(t)
	driver := NewDriver(fakeEmulator(t))
	ctx := context.Background()

	attached, err := driver.Attach(ctx, instance.Spec{Port: freePort(t)})
	if err != nil {
		t.Fatal(err)
	}

	status := attached.Status(ctx)
	if status.Ownership != instance.External || status.Process != nil {
		t.Errorf("status = %+v, want external with no process", status)
	}
	if status.ReleaseBasis != instance.Unknown {
		t.Errorf("release basis = %s, want unknown", status.ReleaseBasis)
	}
	if status.Healthy {
		t.Error("an instance with no run folder reported healthy")
	}
	if err := attached.Stop(ctx); !errors.Is(err, instance.ErrExternal) {
		t.Errorf("Stop of an external instance: %v, want ErrExternal", err)
	}
	if attached.Logs() != nil {
		t.Error("an external instance has logs")
	}
}

// The Phase 1 check for step 3: one managed and one external instance in one
// registry; Shutdown stops only the managed one.
func TestShutdownStopsTheManagedInstanceAndLeavesTheExternalOneRunning(t *testing.T) {
	isolateHome(t)
	registry := instance.NewRegistry(NewDriver(fakeEmulator(t)))
	ctx := context.Background()

	externalPort := freePort(t)
	externalProcess := startExternal(t, externalPort)
	if _, err := registry.Attach(ctx, Product, instance.Spec{Port: externalPort}); err != nil {
		t.Fatal(err)
	}
	managed, err := registry.Start(ctx, Product, instance.Spec{Port: freePort(t)})
	if err != nil {
		t.Fatal(err)
	}

	if err := registry.Shutdown(ctx); err != nil {
		t.Fatal(err)
	}

	process := managed.Status(ctx).Process
	if process == nil || process.Active() {
		t.Errorf("managed process after Shutdown = %+v, want stopped", process)
	}
	if !alive(externalProcess) {
		t.Error("Shutdown stopped the external instance")
	}
}

func TestStartRefusesAPortAnotherProgramHolds(t *testing.T) {
	isolateHome(t)
	registry := instance.NewRegistry(NewDriver(fakeEmulator(t)))
	port := freePort(t)
	startExternal(t, port)

	_, err := registry.Start(context.Background(), Product, instance.Spec{Port: port})
	if !errors.Is(err, instance.ErrPortInUse) {
		t.Errorf("Start on a busy port: %v, want ErrPortInUse", err)
	}
}

func TestDiscoverFindsRunFoldersWithConfig(t *testing.T) {
	home := isolateHome(t)
	root := filepath.Join(home, ".aws", "emulator")
	writeRunFolder(t, root, "9401", true)
	writeRunFolder(t, root, "9402", false) // stopped: the emulator emptied it
	writeRunFolder(t, root, "9400", true)
	writeRunFolder(t, root, "notes", true) // not a port

	specs, err := NewDriver("").Discover(context.Background())
	if err != nil {
		t.Fatal(err)
	}

	if len(specs) != 2 || specs[0].Port != 9400 || specs[1].Port != 9401 {
		t.Errorf("Discover = %+v, want ports 9400 and 9401", specs)
	}
}

func TestDiscoverWithNoRunFoldersFindsNothing(t *testing.T) {
	isolateHome(t)

	specs, err := NewDriver("").Discover(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(specs) != 0 {
		t.Errorf("Discover = %+v, want none", specs)
	}
}

func TestDriverWithoutABinaryCannotManage(t *testing.T) {
	isolateHome(t)
	t.Setenv("PATH", t.TempDir())
	driver := NewDriver("")

	if driver.Info().CanManage {
		t.Error("CanManage with no binary on PATH")
	}
	_, err := driver.Start(context.Background(), instance.Spec{Port: freePort(t)})
	if !errors.Is(err, instance.ErrNoBinary) {
		t.Errorf("Start with no binary: %v, want ErrNoBinary", err)
	}
}

// writeRunFolder makes root/name, with a config file in it if withConfig.
func writeRunFolder(t *testing.T, root, name string, withConfig bool) {
	t.Helper()
	dir := filepath.Join(root, name)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if !withConfig {
		return
	}
	if err := os.WriteFile(filepath.Join(dir, "config"), []byte("[default]\n"), 0o600); err != nil {
		t.Fatal(err)
	}
}
