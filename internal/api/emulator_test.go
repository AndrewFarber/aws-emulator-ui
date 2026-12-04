//go:build unix

// The fake emulator is a shell script, and the tests use Unix signals.

package api

import (
	"bufio"
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/AndrewFarber/slipwork/src/engine/drivers/awsemulator"
	"github.com/AndrewFarber/slipwork/src/engine/drivers/awsemulator/emulatortest"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
)

func TestMain(m *testing.M) {
	emulatortest.MaybeRunFake()
	os.Exit(m.Run())
}

// newProcessServer serves the API with a Process that runs a fake emulator.
func newProcessServer(t *testing.T) (http.Handler, *awsemulator.Process) {
	t.Helper()
	script := emulatortest.Script(t, emulatortest.Options{})
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	_ = ln.Close()
	proc := awsemulator.NewProcess(script, port, func(context.Context) error { return nil })
	t.Cleanup(func() { _ = proc.Stop(context.Background()) })
	return New(Options{
		Emulator: awsemulator.NewSource(t.TempDir()),
		Port:     port,
		Process:  proc,
		S3:       newFakeS3(),
		Hosts:    []string{host},
	}), proc
}

func statusOf(t *testing.T, h http.Handler) EmulatorStatus {
	t.Helper()
	var st Status
	if err := json.Unmarshal(do(t, h, http.MethodGet, "/api/status", nil).Body.Bytes(), &st); err != nil {
		t.Fatal(err)
	}
	return st.Emulator
}

func TestEmulatorStartStop(t *testing.T) {
	h, proc := newProcessServer(t)
	if st := statusOf(t, h); !st.CanStart || st.Managed.State != instance.Stopped {
		t.Fatalf("initial status: %+v", st)
	}
	if rec := do(t, h, http.MethodPost, "/api/emulator/stop", nil); rec.Code != http.StatusConflict {
		t.Fatalf("stop with nothing running: got %d, want 409", rec.Code)
	}
	if rec := do(t, h, http.MethodPost, "/api/emulator/start", nil); rec.Code != http.StatusAccepted {
		t.Fatalf("start: %d %s", rec.Code, rec.Body)
	}
	deadline := time.Now().Add(5 * time.Second)
	for proc.Status().State != instance.Running && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if st := statusOf(t, h); st.Managed.State != instance.Running || st.Managed.PID == 0 {
		t.Fatalf("after start: %+v", st.Managed)
	}
	if rec := do(t, h, http.MethodPost, "/api/emulator/start", nil); rec.Code != http.StatusConflict {
		t.Fatalf("second start: got %d, want 409", rec.Code)
	}
	if rec := do(t, h, http.MethodPost, "/api/emulator/stop", nil); rec.Code != http.StatusOK {
		t.Fatalf("stop: %d %s", rec.Code, rec.Body)
	}
	if st := statusOf(t, h); st.Managed.State != instance.Stopped {
		t.Fatalf("after stop: %+v", st.Managed)
	}
}

func TestEmulatorStartIsCSRFGuarded(t *testing.T) {
	h, proc := newProcessServer(t)
	rec := do(t, h, http.MethodPost, "/api/emulator/start", nil, "Origin", "http://evil.example")
	if rec.Code != http.StatusForbidden || proc.Status().State != instance.Stopped {
		t.Fatalf("cross-origin start: got %d, state %s", rec.Code, proc.Status().State)
	}
}

func TestEmulatorLogsStream(t *testing.T) {
	h, proc := newProcessServer(t)
	srv := httptest.NewServer(h)
	defer srv.Close()
	if err := proc.Start(); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, srv.URL+"/api/emulator/logs", http.NoBody)
	req.Host = host
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	if ct := resp.Header.Get("Content-Type"); ct != "text/event-stream" {
		t.Fatalf("Content-Type %q", ct)
	}
	sc := bufio.NewScanner(resp.Body)
	for sc.Scan() {
		if strings.HasPrefix(sc.Text(), "data: ") && strings.Contains(sc.Text(), "fake emulator -p") {
			return
		}
	}
	t.Fatalf("no emulator output in the stream: %v", sc.Err())
}

func TestEmulatorRoutesWithoutProcess(t *testing.T) {
	h := newTestServer(t, newFakeS3(), nil)
	if st := statusOf(t, h); st.CanStart {
		t.Fatalf("CanStart without a Process: %+v", st)
	}
	if rec := do(t, h, http.MethodPost, "/api/emulator/start", nil); rec.Code != http.StatusNotImplemented {
		t.Fatalf("got %d, want 501", rec.Code)
	}
}

func TestResumeAfter(t *testing.T) {
	tests := []struct {
		id      string
		seq     int64
		resumed bool
	}{
		{"", -1, false},
		{"abc-41", 41, true},
		{"abc--1", -1, true},
		{"old-1500", -1, false}, // from an earlier slipwork ui
		{"1500", -1, false},     // pre-epoch format
		{"abc-x", -1, false},
	}
	for _, tt := range tests {
		if seq, ok := resumeAfter(tt.id, "abc"); seq != tt.seq || ok != tt.resumed {
			t.Errorf("resumeAfter(%q) = %d, %v; want %d, %v", tt.id, seq, ok, tt.seq, tt.resumed)
		}
	}
}

func TestEmulatorLogsResetOnStaleID(t *testing.T) {
	h, proc := newProcessServer(t)
	srv := httptest.NewServer(h)
	defer srv.Close()
	_, _ = proc.Logs().Write([]byte("line zero\n"))
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, srv.URL+"/api/emulator/logs", http.NoBody)
	req.Host = host
	req.Header.Set("Last-Event-ID", "stale-1500")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	sc := bufio.NewScanner(resp.Body)
	var got []string
	for sc.Scan() && len(got) < 4 {
		if sc.Text() != "" {
			got = append(got, sc.Text())
		}
	}
	epoch := proc.Logs().Epoch()
	want := []string{"event: reset", "id: " + epoch + "--1", "data: reset", "id: " + epoch + "-0"}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("stream starts\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}
