//go:build unix

package awsemulator

import (
	"os"
	"syscall"
)

// signalGroup signals the child's whole process group, so helpers the
// emulator starts go with it.
func signalGroup(p *os.Process, sig syscall.Signal) {
	_ = syscall.Kill(-p.Pid, sig) // already gone is fine
}
