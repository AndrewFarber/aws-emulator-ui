package instance

import (
	"bytes"
	"strconv"
	"sync"
	"time"
)

// maxLineBytes caps one log line. Output that never ends a line (a progress
// bar redrawn with \r, say) is cut into lines of this size instead of growing
// without bound.
const maxLineBytes = 64 << 10

// LogLine is one line of an instance's output. Seq increases by one per line.
type LogLine struct {
	Seq  int64  `json:"seq"`
	Text string `json:"text"`
}

// LogBuffer keeps the last lines written to it, and wakes readers waiting for
// more. It is an io.Writer, for a child process's stdout and stderr.
type LogBuffer struct {
	// epoch identifies this buffer, so a reader resuming after a Seq from
	// another buffer (an earlier engine run) can tell its position is meaningless.
	epoch string

	mu      sync.Mutex
	max     int
	lines   []LogLine
	next    int64
	partial []byte
	wake    chan struct{}
}

// NewLogBuffer returns a buffer keeping up to maxLines lines.
func NewLogBuffer(maxLines int) *LogBuffer {
	return &LogBuffer{
		epoch: strconv.FormatInt(time.Now().UnixNano(), 36),
		max:   maxLines,
		wake:  make(chan struct{}),
	}
}

// Epoch is unique to this buffer; Seq values are only comparable within it.
func (b *LogBuffer) Epoch() string { return b.epoch }

// Write splits p into lines; a trailing partial line waits for its newline,
// up to maxLineBytes.
func (b *LogBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.partial = append(b.partial, p...)
	added := false
	for {
		line, ok := b.cutLine()
		if !ok {
			break
		}
		b.lines = append(b.lines, LogLine{Seq: b.next, Text: string(line)})
		b.next++
		added = true
	}
	// Copy the rest, so the consumed prefix's memory can be freed.
	b.partial = append([]byte(nil), b.partial...)
	if over := len(b.lines) - b.max; over > 0 {
		b.lines = append(b.lines[:0:0], b.lines[over:]...)
	}
	if added {
		close(b.wake)
		b.wake = make(chan struct{})
	}
	return len(p), nil
}

// cutLine removes the next complete line from partial: up to its newline, or
// maxLineBytes if that comes first. Called with mu held.
func (b *LogBuffer) cutLine() ([]byte, bool) {
	i := bytes.IndexByte(b.partial, '\n')
	switch {
	case i >= 0 && i <= maxLineBytes:
		line := bytes.TrimRight(b.partial[:i], "\r")
		b.partial = b.partial[i+1:]
		return line, true
	case len(b.partial) > maxLineBytes:
		line := b.partial[:maxLineBytes]
		b.partial = b.partial[maxLineBytes:]
		return line, true
	}
	return nil, false
}

// Since returns the kept lines after seq (-1 for all), and a channel that is
// closed when more arrive.
func (b *LogBuffer) Since(seq int64) ([]LogLine, <-chan struct{}) {
	b.mu.Lock()
	defer b.mu.Unlock()
	var out []LogLine
	for _, l := range b.lines {
		if l.Seq > seq {
			out = append(out, l)
		}
	}
	return out, b.wake
}
