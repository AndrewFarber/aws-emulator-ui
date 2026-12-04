package instance

import (
	"bytes"
	"strings"
	"testing"
)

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
