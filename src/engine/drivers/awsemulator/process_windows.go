//go:build windows

package awsemulator

import (
	"os"
	"syscall"
)

// AWS ships no native aws-emulator for Windows, so this only matters with
// --emulator-bin. Without process groups or signals, Stop can't ask the
// emulator to exit gracefully, and helpers it starts may outlive it.

// childAttrs has nothing to add on Windows.
func childAttrs() *syscall.SysProcAttr { return nil }

// signalGroup kills the child: Windows can't deliver SIGTERM, so a stop is
// always immediate.
func signalGroup(p *os.Process, _ syscall.Signal) {
	_ = p.Kill() // already gone is fine
}

// groupListensOn can't tell who holds a port; the alive check in
// checkOwnsPort still applies.
func groupListensOn(_, _ int) (listening, known bool) { return false, false }
