// Package engine is slipwork's core: it registers the engine's methods on an
// rpc.Router and serves them to the desktop app. The CLI uses the same
// packages directly.
//
// It is cloud-neutral (ontology rule 13). A cloud's own methods, such as S3
// file transfers, are registered by that cloud's package.
package engine

import (
	"context"
	"io"
	"log"
	"sync"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/invoke"
	"github.com/AndrewFarber/slipwork/src/engine/rpc"
)

// ProtocolVersion is the version of the engine's protocol. A client that
// speaks another version is refused by engine.hello.
const ProtocolVersion = 1

// LogTopic is the notification topic for an instance's log lines. Its key
// is the instance ID.
const LogTopic = "instance.log"

// Engine serves instances, calls and logs to one client.
type Engine struct {
	version      string
	registry     *instance.Registry
	caller       *invoke.Caller
	observations *catalog.Observations
	catalogs     *catalog.Store

	// mu guards the fields below.
	mu sync.Mutex
	// serving is the context of the current Serve; log forwarders run
	// within it, so they stop when serving does.
	serving context.Context
	conn    *rpc.Conn
	// logForwarders cancels the goroutine forwarding each managed
	// instance's log lines, so a restart replaces it.
	logForwarders map[instance.ID]context.CancelFunc
}

// New returns an Engine reporting version, using registry for instances,
// caller for calls, observations for what calls have seen, and catalogs for
// what each release covers.
func New(version string, registry *instance.Registry, caller *invoke.Caller, observations *catalog.Observations, catalogs *catalog.Store) *Engine {
	return &Engine{
		version:       version,
		registry:      registry,
		caller:        caller,
		observations:  observations,
		catalogs:      catalogs,
		logForwarders: map[instance.ID]context.CancelFunc{},
	}
}

// Serve serves router to one client on in and out until in ends or ctx is
// done. It doesn't stop instances; the caller decides that afterwards.
func (e *Engine) Serve(ctx context.Context, router *rpc.Router, in io.Reader, out io.Writer) error {
	serving, stopServing := context.WithCancel(ctx)
	defer stopServing()

	conn := rpc.NewConn(router, in, out)
	e.mu.Lock()
	e.serving = serving
	e.conn = conn
	e.mu.Unlock()

	return conn.Serve(serving)
}

// LogParams are the params of an instance.log notification.
type LogParams struct {
	Instance instance.ID        `json:"instance"`
	Epoch    string             `json:"epoch"`
	Lines    []instance.LogLine `json:"lines"`
}

// forwardLogs publishes a managed instance's log lines to subscribers as
// they arrive, until serving stops. It replaces any forwarder for an earlier
// instance with the same ID.
func (e *Engine) forwardLogs(started instance.Instance) {
	logs := started.Logs()
	if logs == nil {
		return
	}

	e.mu.Lock()
	defer e.mu.Unlock()
	if e.serving == nil {
		return
	}
	if previous, found := e.logForwarders[started.ID()]; found {
		previous()
	}
	forwarding, stopForwarding := context.WithCancel(e.serving)
	e.logForwarders[started.ID()] = stopForwarding

	go publishLogs(forwarding, e.conn, started.ID(), logs)
}

// publishLogs sends every new line in logs as an instance.log notification
// until ctx is done. The rpc.Conn drops them unless the client subscribed.
func publishLogs(ctx context.Context, conn *rpc.Conn, id instance.ID, logs *instance.LogBuffer) {
	topic := rpc.Topic{Name: LogTopic, Key: string(id)}
	seq := int64(-1)
	for {
		lines, more := logs.Since(seq)
		if len(lines) > 0 {
			seq = lines[len(lines)-1].Seq
			params := LogParams{Instance: id, Epoch: logs.Epoch(), Lines: lines}
			if err := conn.Publish(topic, params); err != nil {
				log.Printf("engine: forward logs of %s: %v", id, err)
				return
			}
		}
		select {
		case <-more:
		case <-ctx.Done():
			return
		}
	}
}
