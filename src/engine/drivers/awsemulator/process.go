package awsemulator

import (
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"sync"
	"syscall"
	"time"
)

// Process errors. The API maps them to HTTP status codes.
var (
	ErrNoBinary       = errors.New("aws-emulator not found on PATH")
	ErrPortInUse      = errors.New("port already in use, by an emulator slipwork didn't start or another program")
	ErrAlreadyRunning = errors.New("emulator already started by slipwork")
	ErrNotManaged     = errors.New("no emulator started by slipwork is running")
)

// State is where a managed emulator is in its life.
type State string

// States of a managed emulator.
const (
	Stopped  State = "stopped"
	Starting State = "starting" // launched, not answering health checks yet
	Running  State = "running"
	Stopping State = "stopping"
	Exited   State = "exited" // stopped by itself; see ProcessStatus.Error
)

// ProcessStatus describes the emulator slipwork manages, if any.
type ProcessStatus struct {
	State   State     `json:"state"`
	PID     int       `json:"pid,omitempty"`
	Started time.Time `json:"started,omitzero"`
	// Error says why the last run ended or failed to start.
	Error string `json:"error,omitempty"`
}

// readyTimeout bounds how long a new emulator may take to pass its health check.
const readyTimeout = 60 * time.Second

// stopTimeout is how long Stop waits after SIGTERM before it sends SIGKILL.
const stopTimeout = 10 * time.Second

// waitDelay bounds how long the emulator's output pipes may stay open after it
// exits. A helper that left the process group can hold them, and Wait would
// otherwise block until that helper exits too. A variable for tests.
var waitDelay = 5 * time.Second

// killTimeout bounds the wait after SIGKILL, so Stop (and slipwork ui's exit)
// never hangs.
const killTimeout = 10 * time.Second

// Process runs one aws-emulator as a child of slipwork, so it lives only as long as
// slipwork does: Stop ends it, and if slipwork dies without stopping it, the kernel
// sends it SIGTERM (Linux). It never stops an emulator it didn't start.
type Process struct {
	bin   string
	port  int
	ready func(context.Context) error
	logs  *LogBuffer

	mu     sync.Mutex
	status ProcessStatus
	cmd    *exec.Cmd
	done   chan struct{} // closed when the current child exits
}

// NewProcess returns a Process that runs bin on port. ready reports whether
// the emulator answers; a Process is Running once it returns nil. An empty bin
// means the emulator binary wasn't found, and Start returns ErrNoBinary.
func NewProcess(bin string, port int, ready func(context.Context) error) *Process {
	return &Process{
		bin:    bin,
		port:   port,
		ready:  ready,
		logs:   NewLogBuffer(2000),
		status: ProcessStatus{State: Stopped},
	}
}

// FindBinary looks up aws-emulator on PATH, returning "" if it isn't there.
func FindBinary() string {
	bin, err := exec.LookPath("aws-emulator")
	if err != nil {
		return ""
	}
	return bin
}

// CanStart reports whether an emulator binary is available.
func (p *Process) CanStart() bool { return p.bin != "" }

// Status returns the current status.
func (p *Process) Status() ProcessStatus {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.status
}

// Logs holds the emulator's output, across runs.
func (p *Process) Logs() *LogBuffer { return p.logs }

// Start launches the emulator and returns once the process is running; it
// becomes Running in the background when its health check passes.
func (p *Process) Start() error {
	if p.bin == "" {
		return ErrNoBinary
	}
	p.mu.Lock()
	switch p.status.State {
	case Starting, Running, Stopping:
		p.mu.Unlock()
		return ErrAlreadyRunning
	}
	// Claim the start before probing the port, so a concurrent Start gets
	// ErrAlreadyRunning, and Status doesn't wait out the probe.
	prev := p.status
	p.status = ProcessStatus{State: Starting}
	p.mu.Unlock()

	if portInUse(p.port) {
		p.mu.Lock()
		p.status = prev
		p.mu.Unlock()
		return fmt.Errorf("port %d: %w", p.port, ErrPortInUse)
	}

	started := make(chan error, 1)
	go p.run(started)
	if err := <-started; err != nil {
		p.mu.Lock()
		p.status = ProcessStatus{State: Exited, Error: err.Error()}
		p.mu.Unlock()
		return err
	}
	go p.waitReady()
	return nil
}

// run starts the child and waits for it. It holds its OS thread throughout:
// Linux sends the parent-death signal when the *thread* that started the child
// exits, and Go may otherwise retire that thread while the child still runs.
func (p *Process) run(started chan<- error) {
	runtime.LockOSThread()
	// The thread stays locked: when this goroutine returns, Go ends the
	// thread, which is harmless once the child is gone.

	port := strconv.Itoa(p.port)
	fmt.Fprintf(p.logs, "slipwork: starting %s -p %s --telemetry off\n", p.bin, port)
	cmd := exec.Command(p.bin, "-p", port, "--telemetry", "off") //nolint:gosec // bin comes from PATH lookup or the --emulator-bin flag
	cmd.Env = append(os.Environ(), "EMULATOR_TELEMETRY=off")
	cmd.Stdout, cmd.Stderr = p.logs, p.logs
	cmd.SysProcAttr = childAttrs()
	cmd.WaitDelay = waitDelay
	if err := cmd.Start(); err != nil {
		fmt.Fprintf(p.logs, "slipwork: start failed: %v\n", err)
		started <- fmt.Errorf("start aws-emulator: %w", err)
		return
	}
	done := make(chan struct{})
	p.mu.Lock()
	p.cmd, p.done = cmd, done
	p.status.PID, p.status.Started = cmd.Process.Pid, time.Now().UTC()
	p.mu.Unlock()
	started <- nil

	err := cmd.Wait()

	p.mu.Lock()
	if p.status.State == Stopping && p.status.Error == "" {
		p.status = ProcessStatus{State: Stopped}
		fmt.Fprintln(p.logs, "slipwork: emulator stopped")
	} else {
		msg := "exited on its own"
		if err != nil {
			msg = "exited: " + err.Error()
		}
		if p.status.State == Starting {
			msg = "failed to start, " + msg
			if portInUse(p.port) {
				msg += fmt.Sprintf(" (port %d is in use by another program)", p.port)
			}
		}
		if p.status.Error != "" {
			msg = p.status.Error
		}
		p.status = ProcessStatus{State: Exited, Error: msg}
		fmt.Fprintf(p.logs, "slipwork: emulator %s\n", msg)
	}
	p.cmd = nil
	p.mu.Unlock()
	close(done)
}

// waitReady moves Starting to Running once the health check passes, and stops
// an emulator that never gets there.
func (p *Process) waitReady() {
	p.mu.Lock()
	done := p.done
	p.mu.Unlock()
	deadline := time.Now().Add(readyTimeout)
	tick := time.NewTicker(250 * time.Millisecond)
	defer tick.Stop()
	for {
		select {
		case <-done:
			return
		case <-tick.C:
		}
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		err := p.ready(ctx)
		cancel()
		if err == nil {
			err = p.checkOwnsPort(done)
		}
		if errors.Is(err, errChildGone) {
			return // run() records how it ended
		}
		if err == nil {
			p.mu.Lock()
			if p.status.State == Starting {
				p.status.State = Running
			}
			p.mu.Unlock()
			fmt.Fprintln(p.logs, "slipwork: emulator is healthy")
			return
		}
		if time.Now().After(deadline) {
			p.mu.Lock()
			p.status.Error = fmt.Sprintf("not healthy after %s: %v", readyTimeout, err)
			p.mu.Unlock()
			_ = p.Stop(context.Background()) // best effort; run() records the exit
			return
		}
	}
}

// Stop ends the emulator slipwork started: SIGTERM, then SIGKILL after a grace
// period. It returns ErrNotManaged when there is none.
func (p *Process) Stop(ctx context.Context) error {
	p.mu.Lock()
	cmd, done := p.cmd, p.done
	if cmd == nil {
		p.mu.Unlock()
		return ErrNotManaged
	}
	if p.status.State != Stopping {
		p.status.State = Stopping
		fmt.Fprintln(p.logs, "slipwork: stopping emulator")
		signalGroup(cmd.Process, syscall.SIGTERM)
	}
	p.mu.Unlock()

	select {
	case <-done:
		return nil
	case <-time.After(stopTimeout):
		fmt.Fprintln(p.logs, "slipwork: emulator ignored SIGTERM; killing it")
	case <-ctx.Done():
	}
	signalGroup(cmd.Process, syscall.SIGKILL)
	select {
	case <-done:
		return nil
	case <-time.After(killTimeout):
		// SIGKILL can't be ignored, so the process is gone; WaitDelay should
		// have released Wait by now. Give up waiting rather than hang.
		return fmt.Errorf("emulator (pid %d) still not reaped %s after SIGKILL", cmd.Process.Pid, killTimeout)
	}
}

// errChildGone means the child exited while being checked.
var errChildGone = errors.New("emulator process exited")

// checkOwnsPort makes sure the emulator answering health checks is the one
// slipwork started: its child must still be alive, and (where the system can
// tell) a process in its process group must hold the listening socket.
// Otherwise an emulator someone else started on the port, between Start's port
// check and the child's bind, would pass for ours.
func (p *Process) checkOwnsPort(done <-chan struct{}) error {
	select {
	case <-done:
		return errChildGone
	default:
	}
	p.mu.Lock()
	pid := p.status.PID
	p.mu.Unlock()
	if listening, known := groupListensOn(pid, p.port); known && !listening {
		return fmt.Errorf("port %d answers, but not from the emulator slipwork started (pid %d)", p.port, pid)
	}
	return nil
}

func portInUse(port int) bool {
	conn, err := net.DialTimeout("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)), 500*time.Millisecond)
	if err != nil {
		return false
	}
	_ = conn.Close() // only probing
	return true
}
