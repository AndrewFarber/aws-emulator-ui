package rpc

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sync"
)

// errMessageTooLarge means a message was longer than MaxMessageSize.
var errMessageTooLarge = errors.New("message too large")

// Topic names a stream of notifications for one subject, such as the log of
// one instance. Notifications for a topic reach a client only after it calls
// "subscribe" with that topic.
type Topic struct {
	// Name is also the method of the notifications, such as "instance.log".
	Name string `json:"topic"`
	// Key picks the subject, such as an instance ID.
	Key string `json:"key"`
}

// Conn serves a Router to one client over a pair of byte streams.
type Conn struct {
	router *Router
	reader *bufio.Reader

	// writeMu keeps messages from interleaving: handlers reply from their
	// own goroutines, and Publish can run at any time.
	writeMu sync.Mutex
	encoder *json.Encoder

	// mu guards inFlight and subscriptions.
	mu sync.Mutex
	// inFlight maps each running request's ID to its context's cancel.
	inFlight      map[string]context.CancelFunc
	subscriptions map[Topic]bool

	// handlers counts running handlers, so Serve can wait for them.
	handlers sync.WaitGroup
}

// NewConn returns a Conn that reads messages from in and writes to out.
func NewConn(router *Router, in io.Reader, out io.Writer) *Conn {
	return &Conn{
		router:        router,
		reader:        bufio.NewReader(in),
		encoder:       json.NewEncoder(out),
		inFlight:      map[string]context.CancelFunc{},
		subscriptions: map[Topic]bool{},
	}
}

// Serve handles messages until the input ends or ctx is done. Each request
// runs in its own goroutine. Before returning, Serve cancels the requests still
// running and waits for their handlers to return.
//
// It returns nil when the input ends, ctx's error when ctx is done, or the
// read error that stopped it.
func (c *Conn) Serve(ctx context.Context) error {
	ctx, cancel := context.WithCancel(ctx)
	// Deferred calls run last-in first-out: cancel the handlers, then wait.
	defer c.handlers.Wait()
	defer cancel()

	messages := make(chan []byte)
	readErr := make(chan error, 1)
	go c.readLoop(ctx, messages, readErr)

	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case err := <-readErr:
			if errors.Is(err, io.EOF) {
				return nil
			}
			return err
		case message := <-messages:
			c.dispatch(ctx, message)
		}
	}
}

// readLoop sends each message to messages until reading fails. A message that
// is too large is answered and skipped. Reading can't be interrupted, so after
// ctx is done the loop exits at its next read or send.
func (c *Conn) readLoop(ctx context.Context, messages chan<- []byte, readErr chan<- error) {
	for {
		message, err := c.readMessage()
		if errors.Is(err, errMessageTooLarge) {
			c.writeError(nullID, codeInvalidRequest, fmt.Sprintf("message larger than %d bytes", MaxMessageSize))
			continue
		}
		if err != nil {
			readErr <- err
			return
		}
		if len(bytes.TrimSpace(message)) == 0 {
			continue
		}
		select {
		case messages <- message:
		case <-ctx.Done():
			return
		}
	}
}

// readMessage returns the next line, without reading more than
// MaxMessageSize of it into memory.
func (c *Conn) readMessage() ([]byte, error) {
	var message []byte
	for {
		chunk, err := c.reader.ReadSlice('\n')
		if len(message)+len(chunk) > MaxMessageSize {
			return nil, c.skipRestOfLine(err)
		}
		// ReadSlice's result is only valid until the next read, so copy it.
		message = append(message, chunk...)

		if errors.Is(err, bufio.ErrBufferFull) {
			continue
		}
		if errors.Is(err, io.EOF) && len(bytes.TrimSpace(message)) > 0 {
			// The last message may have no newline after it.
			return message, nil
		}
		if err != nil {
			return nil, err
		}
		return message, nil
	}
}

// skipRestOfLine discards input up to the end of the current line. It
// returns errMessageTooLarge, or the read error that ended the input first.
func (c *Conn) skipRestOfLine(err error) error {
	for errors.Is(err, bufio.ErrBufferFull) {
		_, err = c.reader.ReadSlice('\n')
	}
	if err != nil {
		return err
	}
	return errMessageTooLarge
}

// dispatch handles one message. Requests to registered methods run in their
// own goroutine; everything else is answered here.
func (c *Conn) dispatch(ctx context.Context, line []byte) {
	var message incoming
	if err := json.Unmarshal(line, &message); err != nil {
		c.writeUnreadable(line, err)
		return
	}
	if message.Version != version || message.Method == "" {
		if !message.isNotification() {
			c.writeError(message.ID, codeInvalidRequest, `a request needs "jsonrpc": "2.0" and a method`)
		}
		return
	}

	if message.isNotification() {
		c.handleNotification(message)
		return
	}

	switch message.Method {
	case "subscribe":
		c.handleSubscription(message, true)
		return
	case "unsubscribe":
		c.handleSubscription(message, false)
		return
	}

	found, ok := c.router.lookup(message.Method)
	if !ok {
		c.writeError(message.ID, codeMethodNotFound, fmt.Sprintf("no method %q", message.Method))
		return
	}

	requestCtx, ok := c.startRequest(ctx, message.ID)
	if !ok {
		c.writeError(message.ID, codeInvalidRequest, fmt.Sprintf("request ID %s is already in use", message.ID))
		return
	}

	c.handlers.Add(1)
	go func() {
		defer c.handlers.Done()
		defer c.finishRequest(message.ID)
		result, err := callHandler(requestCtx, found.call, message.Params)
		c.reply(message.ID, result, err)
	}()
}

// writeUnreadable answers a line that isn't a JSON-RPC message.
func (c *Conn) writeUnreadable(line []byte, err error) {
	if !json.Valid(line) {
		c.writeError(nullID, codeParseError, fmt.Sprintf("not valid JSON: %v", err))
		return
	}
	// Valid JSON of the wrong shape, such as an array (a batch, which this
	// protocol doesn't support) or a field of the wrong type.
	c.writeError(nullID, codeInvalidRequest, fmt.Sprintf("not a JSON-RPC message: %v", err))
}

// handleNotification acts on a notification from the client. The only one
// the protocol defines is "$/cancelRequest"; others are ignored.
func (c *Conn) handleNotification(message incoming) {
	if message.Method != "$/cancelRequest" {
		return
	}
	params, err := decodeParams[cancelParams](message.Params)
	if err != nil {
		return
	}
	c.mu.Lock()
	cancel, running := c.inFlight[string(params.ID)]
	c.mu.Unlock()
	if running {
		cancel()
	}
}

// handleSubscription answers "subscribe" (add) and "unsubscribe" (remove).
func (c *Conn) handleSubscription(message incoming, add bool) {
	topic, err := decodeParams[Topic](message.Params)
	if err != nil {
		c.reply(message.ID, nil, err)
		return
	}
	if topic.Name == "" {
		c.reply(message.ID, nil, NewError(Invalid, "params: topic is empty"))
		return
	}

	c.mu.Lock()
	if add {
		c.subscriptions[topic] = true
	} else {
		delete(c.subscriptions, topic)
	}
	c.mu.Unlock()

	c.reply(message.ID, struct{}{}, nil)
}

// startRequest records a running request and returns its context, which is
// canceled by "$/cancelRequest" or when Serve returns. It returns false if a
// request with the same ID is still running.
func (c *Conn) startRequest(ctx context.Context, id json.RawMessage) (context.Context, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()

	key := string(id)
	if _, running := c.inFlight[key]; running {
		return nil, false
	}
	requestCtx, cancel := context.WithCancel(ctx)
	c.inFlight[key] = cancel
	return requestCtx, true
}

// finishRequest releases a finished request's context.
func (c *Conn) finishRequest(id json.RawMessage) {
	c.mu.Lock()
	defer c.mu.Unlock()

	key := string(id)
	c.inFlight[key]()
	delete(c.inFlight, key)
}

// callHandler runs a handler, turning a panic into an internal error so one
// bad request can't take the engine down.
func callHandler(ctx context.Context, call handlerFunc, params json.RawMessage) (result any, err error) {
	defer func() {
		if recovered := recover(); recovered != nil {
			result = nil
			err = fmt.Errorf("handler panicked: %v", recovered)
		}
	}()
	return call(ctx, params)
}

// reply sends a request's result, or its error. A failed write is dropped:
// the client is gone, and the closed input that follows ends Serve.
func (c *Conn) reply(id json.RawMessage, result any, err error) {
	if err != nil {
		_ = c.write(response{Version: version, ID: id, Error: toErrorObject(err)})
		return
	}
	encoded, err := json.Marshal(result)
	if err != nil {
		c.writeError(id, codeInternalError, fmt.Sprintf("encode result: %v", err))
		return
	}
	_ = c.write(response{Version: version, ID: id, Result: encoded})
}

// writeError sends a protocol error, one without an ErrorKind. A failed write
// is dropped, as in reply.
func (c *Conn) writeError(id json.RawMessage, code int, message string) {
	_ = c.write(response{
		Version: version,
		ID:      id,
		Error:   &errorObject{Code: code, Message: message},
	})
}

// Notify sends a notification to the client.
func (c *Conn) Notify(method string, params any) error {
	return c.write(notification{Version: version, Method: method, Params: params})
}

// Publish sends params as a notification named topic.Name, if the client
// subscribed to topic. It does nothing otherwise.
func (c *Conn) Publish(topic Topic, params any) error {
	c.mu.Lock()
	subscribed := c.subscriptions[topic]
	c.mu.Unlock()

	if !subscribed {
		return nil
	}
	return c.Notify(topic.Name, params)
}

// write sends one message as one line.
func (c *Conn) write(message any) error {
	c.writeMu.Lock()
	defer c.writeMu.Unlock()

	if err := c.encoder.Encode(message); err != nil {
		return fmt.Errorf("write message: %w", err)
	}
	return nil
}
