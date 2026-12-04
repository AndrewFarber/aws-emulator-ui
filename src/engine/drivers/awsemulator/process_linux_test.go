//go:build linux

package awsemulator

import (
	"net"
	"syscall"
	"testing"
)

func TestGroupListensOn(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = ln.Close() }()
	port := ln.Addr().(*net.TCPAddr).Port

	if listening, known := groupListensOn(syscall.Getpgrp(), port); !known || !listening {
		t.Errorf("own listener: listening=%t known=%t, want true true", listening, known)
	}
	// No real process group has a negative id.
	if listening, known := groupListensOn(-1, port); !known || listening {
		t.Errorf("other group: listening=%t known=%t, want false true", listening, known)
	}
	if listening, known := groupListensOn(syscall.Getpgrp(), freePort(t)); !known || listening {
		t.Errorf("unused port: listening=%t known=%t, want false true", listening, known)
	}
}
