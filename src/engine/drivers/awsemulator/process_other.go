//go:build unix && !linux

package awsemulator

import "syscall"

// childAttrs puts the emulator in its own process group. Without Linux's
// parent-death signal, an emulator outlives an slipwork that is killed with
// SIGKILL; a normal exit still stops it.
func childAttrs() *syscall.SysProcAttr {
	return &syscall.SysProcAttr{Setpgid: true}
}

// groupListensOn can't tell who holds a port without /proc; the alive check
// in checkOwnsPort still applies.
func groupListensOn(_, _ int) (listening, known bool) { return false, false }
