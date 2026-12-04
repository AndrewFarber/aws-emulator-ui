//go:build unix

// The fake emulator is a shell script, and the tests use Unix signals.

package awsemulator

import (
	"bytes"
	"context"
	"errors"
	"net"
	"os"
	"runtime"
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

// fakeEmulator is a fake aws-emulator that listens on its port and runs until
// SIGTERM (see emulatortest).
func fakeEmulator(t *testing.T) string {
	t.Helper()
	return emulatortest.Script(t, emulatortest.Options{})
}

func freePort(t *testing.T) int {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	_ = ln.Close()
	return port
}

func waitFor(t *testing.T, p *Process, want State) ProcessStatus {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if st := p.Status(); st.State == want {
			return st
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("state %s, want %s", p.Status().State, want)
	return ProcessStatus{}
}

func logText(p *Process) string {
	lines, _ := p.Logs().Since(-1)
	var b strings.Builder
	for _, l := range lines {
		b.WriteString(l.Text + "\n")
	}
	return b.String()
}

func ready(context.Context) error { return nil }

func TestProcessStartStop(t *testing.T) {
	port := freePort(t)
	p := NewProcess(fakeEmulator(t), port, ready)
	if err := p.Start(); err != nil {
		t.Fatal(err)
	}
	st := waitFor(t, p, Running)
	if st.PID == 0 || st.Started.IsZero() {
		t.Errorf("running status without pid or start time: %+v", st)
	}
	if err := p.Start(); !errors.Is(err, ErrAlreadyRunning) {
		t.Errorf("second Start: %v, want ErrAlreadyRunning", err)
	}
	if err := p.Stop(context.Background()); err != nil {
		t.Fatal(err)
	}
	if st := p.Status(); st.State != Stopped || st.Error != "" {
		t.Errorf("after Stop: %+v", st)
	}
	logs := logText(p)
	for _, want := range []string{
		"fake emulator -p " + strconv.Itoa(port) + " --telemetry off",
		"telemetry=off",
		"got TERM",
		"slipwork: emulator stopped",
	} {
		if !strings.Contains(logs, want) {
			t.Errorf("logs missing %q:\n%s", want, logs)
		}
	}
	if err := p.Stop(context.Background()); !errors.Is(err, ErrNotManaged) {
		t.Errorf("Stop when stopped: %v, want ErrNotManaged", err)
	}
	// It can start again after a stop.
	if err := p.Start(); err != nil {
		t.Fatal(err)
	}
	waitFor(t, p, Running)
	_ = p.Stop(context.Background())
}

func TestProcessExitsOnItsOwn(t *testing.T) {
	p := NewProcess(emulatortest.Script(t, emulatortest.Options{ExitCode: 3, NoListen: true}), freePort(t), func(context.Context) error {
		return errors.New("not yet")
	})
	if err := p.Start(); err != nil {
		t.Fatal(err)
	}
	st := waitFor(t, p, Exited)
	if !strings.Contains(st.Error, "exit status 3") {
		t.Errorf("exit not reported: %+v", st)
	}
}

func TestProcessRefusesBusyPort(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = ln.Close() }()
	p := NewProcess(fakeEmulator(t), ln.Addr().(*net.TCPAddr).Port, ready)
	if err := p.Start(); !errors.Is(err, ErrPortInUse) {
		t.Fatalf("Start on a busy port: %v, want ErrPortInUse", err)
	}
	if st := p.Status(); st.State != Stopped {
		t.Errorf("state after refusal: %+v", st)
	}
	if err := p.Stop(context.Background()); !errors.Is(err, ErrNotManaged) {
		t.Errorf("Stop must not touch an emulator it didn't start: %v", err)
	}
}

func TestProcessNoBinary(t *testing.T) {
	p := NewProcess("", freePort(t), ready)
	if p.CanStart() {
		t.Error("CanStart with no binary")
	}
	if err := p.Start(); !errors.Is(err, ErrNoBinary) {
		t.Fatalf("got %v, want ErrNoBinary", err)
	}
}

func TestLogBuffer(t *testing.T) {
	b := NewLogBuffer(3)
	_, wake := b.Since(-1)
	_, _ = b.Write([]byte("one\ntw"))
	select {
	case <-wake:
	default:
		t.Fatal("a complete line didn't wake readers")
	}
	_, _ = b.Write([]byte("o\r\nthree\nfour\n"))
	lines, _ := b.Since(-1)
	if len(lines) != 3 || lines[0].Text != "two" || lines[2].Text != "four" || lines[2].Seq != 3 {
		t.Fatalf("kept lines: %+v", lines)
	}
	if after, _ := b.Since(2); len(after) != 1 || after[0].Text != "four" {
		t.Fatalf("Since(2): %+v", after)
	}
}

func TestLogBufferCapsLongLines(t *testing.T) {
	b := NewLogBuffer(10)
	_, _ = b.Write(bytes.Repeat([]byte("x"), maxLineBytes+5))
	lines, _ := b.Since(-1)
	if len(lines) != 1 || len(lines[0].Text) != maxLineBytes {
		t.Fatalf("an over-long partial line wasn't cut: %d lines", len(lines))
	}
	_, _ = b.Write([]byte("\n\n"))
	lines, _ = b.Since(-1)
	if len(lines) != 3 || lines[1].Text != "xxxxx" || lines[2].Text != "" {
		t.Fatalf("lines after the cut: %+v", lines[1:])
	}
}

func TestLogBufferEpochsDiffer(t *testing.T) {
	a, b := NewLogBuffer(1), NewLogBuffer(1)
	if a.Epoch() == "" || a.Epoch() == b.Epoch() || strings.Contains(a.Epoch(), "-") {
		t.Fatalf("epochs %q and %q", a.Epoch(), b.Epoch())
	}
}

// Fix for a Stop that hung: a helper that escaped the process group keeps the
// output pipe open after the emulator exits. WaitDelay must release Wait.
func TestProcessStopWithEscapedPipeHolder(t *testing.T) {
	old := waitDelay
	waitDelay = 300 * time.Millisecond
	t.Cleanup(func() { waitDelay = old })

	p := NewProcess(emulatortest.Script(t, emulatortest.Options{HoldStdout: true}), freePort(t), ready)
	if err := p.Start(); err != nil {
		t.Fatal(err)
	}
	waitFor(t, p, Running)
	t.Cleanup(func() { killHolder(t, logText(p)) })

	stopped := make(chan error, 1)
	go func() { stopped <- p.Stop(context.Background()) }()
	select {
	case err := <-stopped:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("Stop hung while a helper held the emulator's output open")
	}
	if st := p.Status(); st.State != Stopped {
		t.Errorf("after Stop: %+v", st)
	}
}

// killHolder ends the fake's stdout-holding grandchild, found in the logs.
func killHolder(t *testing.T, logs string) {
	t.Helper()
	for _, line := range strings.Split(logs, "\n") {
		if pid, ok := strings.CutPrefix(line, "holder pid "); ok {
			if n, err := strconv.Atoi(pid); err == nil {
				_ = syscall.Kill(n, syscall.SIGKILL)
			}
		}
	}
}

// Fix for marking a foreign emulator Running: another program binds the port
// after Start's check, so health checks pass while our child is failing.
func TestProcessIgnoresForeignListener(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("telling who holds the port needs /proc (groupListensOn)")
	}
	port := freePort(t)
	p := NewProcess(emulatortest.Script(t, emulatortest.Options{
		NoListen: true, ExitCode: 1, ExitAfter: time.Second,
	}), port, ready)
	if err := p.Start(); err != nil {
		t.Fatal(err)
	}
	// The "other emulator": this test process, outside the child's group.
	ln, err := net.Listen("tcp", "127.0.0.1:"+strconv.Itoa(port))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = ln.Close() }()

	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		st := p.Status()
		if st.State == Running {
			t.Fatalf("marked Running for a listener it doesn't own: %+v", st)
		}
		if st.State == Exited {
			if !strings.Contains(st.Error, "failed to start") || !strings.Contains(st.Error, "in use by another program") {
				t.Errorf("exit not explained: %q", st.Error)
			}
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("state %s, want exited", p.Status().State)
}
