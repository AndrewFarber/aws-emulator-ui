package instance

import "time"

// ProcessState is where a managed instance's process is in its life: the
// "Process state" closed set in docs/ontology.md.
type ProcessState string

// Process states. Adding one is a change to docs/ontology.md first.
const (
	Stopped  ProcessState = "stopped"
	Starting ProcessState = "starting" // launched, not answering health checks yet
	Running  ProcessState = "running"
	Stopping ProcessState = "stopping"
	Exited   ProcessState = "exited" // stopped by itself; see ProcessStatus.Error
)

// ProcessStatus describes the process behind a managed instance.
type ProcessStatus struct {
	State   ProcessState `json:"state"`
	PID     int          `json:"pid,omitempty"`
	Started time.Time    `json:"started,omitzero"`
	// Error says why the last run ended or failed to start.
	Error string `json:"error,omitempty"`
}

// Active reports whether the process is starting, running or stopping, so
// another can't start on its port.
func (s ProcessStatus) Active() bool {
	switch s.State {
	case Starting, Running, Stopping:
		return true
	}
	return false
}
