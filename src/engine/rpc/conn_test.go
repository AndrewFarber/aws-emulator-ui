package rpc

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"reflect"
	"strings"
	"testing"
	"time"
)

// waitTime bounds every wait in these tests, so a bug fails fast instead of
// hanging the test run.
const waitTime = 2 * time.Second

// testClient drives a Conn the way the desktop app will: it writes lines to
// the Conn's input and reads lines from its output.
type testClient struct {
	t        *testing.T
	conn     *Conn
	input    *io.PipeWriter
	received chan map[string]any
	served   chan error
}

// startConn serves router on a new Conn and returns a client for it. The Conn
// stops when the test ends.
func startConn(t *testing.T, router *Router) *testClient {
	t.Helper()
	inReader, inWriter := io.Pipe()
	outReader, outWriter := io.Pipe()

	client := &testClient{
		t:        t,
		conn:     NewConn(router, inReader, outWriter),
		input:    inWriter,
		received: make(chan map[string]any, 16),
		served:   make(chan error, 1),
	}

	go func() {
		client.served <- client.conn.Serve(context.Background())
		_ = outWriter.Close()
	}()

	go func() {
		scanner := bufio.NewScanner(outReader)
		scanner.Buffer(make([]byte, 64*1024), 4*MaxMessageSize)
		for scanner.Scan() {
			var message map[string]any
			if err := json.Unmarshal(scanner.Bytes(), &message); err != nil {
				t.Errorf("Conn wrote invalid JSON %q: %v", scanner.Text(), err)
				return
			}
			client.received <- message
		}
	}()

	t.Cleanup(func() {
		_ = inWriter.Close()
	})
	return client
}

// send writes one line to the Conn.
func (c *testClient) send(line string) {
	c.t.Helper()
	if _, err := io.WriteString(c.input, line+"\n"); err != nil {
		c.t.Fatalf("send: %v", err)
	}
}

// receive returns the next message the Conn wrote.
func (c *testClient) receive() map[string]any {
	c.t.Helper()
	select {
	case message := <-c.received:
		return message
	case <-time.After(waitTime):
		c.t.Fatal("no message from the Conn")
		return nil
	}
}

// expectNothing fails if the Conn writes a message soon.
func (c *testClient) expectNothing() {
	c.t.Helper()
	select {
	case message := <-c.received:
		c.t.Fatalf("unexpected message %v", message)
	case <-time.After(100 * time.Millisecond):
	}
}

// errorCode returns a response's JSON-RPC error code, or fails.
func errorCode(t *testing.T, message map[string]any) int {
	t.Helper()
	errorMember, ok := message["error"].(map[string]any)
	if !ok {
		t.Fatalf("expected an error response, got %v", message)
	}
	return int(errorMember["code"].(float64))
}

// errorKind returns a response's error kind, or "" if it has none.
func errorKind(t *testing.T, message map[string]any) string {
	t.Helper()
	errorMember, ok := message["error"].(map[string]any)
	if !ok {
		t.Fatalf("expected an error response, got %v", message)
	}
	data, ok := errorMember["data"].(map[string]any)
	if !ok {
		return ""
	}
	kind, _ := data["kind"].(string)
	return kind
}

type echoParams struct {
	Text string `json:"text"`
}

type echoResult struct {
	Text string `json:"text"`
}

// newEchoRouter returns a Router with one method, "echo".
func newEchoRouter() *Router {
	router := NewRouter()
	Handle(router, Method{Name: "echo"}, func(_ context.Context, p echoParams) (echoResult, error) {
		return echoResult(p), nil
	})
	return router
}

func TestCallReturnsResult(t *testing.T) {
	client := startConn(t, newEchoRouter())

	client.send(`{"jsonrpc":"2.0","id":1,"method":"echo","params":{"text":"hi"}}`)
	response := client.receive()

	if response["id"] != 1.0 {
		t.Errorf("id = %v, want 1", response["id"])
	}
	result := response["result"].(map[string]any)
	if result["text"] != "hi" {
		t.Errorf("result = %v, want text hi", result)
	}
}

func TestUnknownMethodIsMethodNotFound(t *testing.T) {
	client := startConn(t, newEchoRouter())

	client.send(`{"jsonrpc":"2.0","id":1,"method":"nope"}`)

	if code := errorCode(t, client.receive()); code != codeMethodNotFound {
		t.Errorf("code = %d, want %d", code, codeMethodNotFound)
	}
}

func TestUnknownParamsFieldIsInvalid(t *testing.T) {
	client := startConn(t, newEchoRouter())

	client.send(`{"jsonrpc":"2.0","id":1,"method":"echo","params":{"text":"hi","extra":1}}`)
	response := client.receive()

	if code := errorCode(t, response); code != codeInvalidParams {
		t.Errorf("code = %d, want %d", code, codeInvalidParams)
	}
	if kind := errorKind(t, response); kind != string(Invalid) {
		t.Errorf("kind = %q, want %q", kind, Invalid)
	}
}

func TestInvalidJSONIsParseError(t *testing.T) {
	client := startConn(t, newEchoRouter())

	client.send(`{"jsonrpc":`)

	if code := errorCode(t, client.receive()); code != codeParseError {
		t.Errorf("code = %d, want %d", code, codeParseError)
	}
}

func TestBatchIsInvalidRequest(t *testing.T) {
	client := startConn(t, newEchoRouter())

	client.send(`[{"jsonrpc":"2.0","id":1,"method":"echo"}]`)

	if code := errorCode(t, client.receive()); code != codeInvalidRequest {
		t.Errorf("code = %d, want %d", code, codeInvalidRequest)
	}
}

func TestOversizedMessageIsRefusedAndServingContinues(t *testing.T) {
	client := startConn(t, newEchoRouter())

	huge := `{"jsonrpc":"2.0","id":1,"method":"echo","params":{"text":"` +
		strings.Repeat("x", MaxMessageSize) + `"}}`
	client.send(huge)
	refused := client.receive()
	if code := errorCode(t, refused); code != codeInvalidRequest {
		t.Errorf("code = %d, want %d", code, codeInvalidRequest)
	}
	if refused["id"] != nil {
		t.Errorf("id = %v, want null", refused["id"])
	}

	client.send(`{"jsonrpc":"2.0","id":2,"method":"echo","params":{"text":"after"}}`)
	if response := client.receive(); response["id"] != 2.0 {
		t.Errorf("after an oversized message, got %v, want the response to request 2", response)
	}
}

func TestNotificationGetsNoResponse(t *testing.T) {
	client := startConn(t, newEchoRouter())

	client.send(`{"jsonrpc":"2.0","method":"echo","params":{"text":"hi"}}`)

	client.expectNothing()
}

func TestRequestsRunConcurrently(t *testing.T) {
	router := NewRouter()
	secondStarted := make(chan struct{})
	Handle(router, Method{Name: "first"}, func(_ context.Context, _ struct{}) (string, error) {
		// Finishes only once the second request is running. If requests ran
		// one at a time, this would time out.
		select {
		case <-secondStarted:
			return "first", nil
		case <-time.After(waitTime):
			return "", errors.New("second request never started")
		}
	})
	Handle(router, Method{Name: "second"}, func(_ context.Context, _ struct{}) (string, error) {
		close(secondStarted)
		return "second", nil
	})
	client := startConn(t, router)

	client.send(`{"jsonrpc":"2.0","id":1,"method":"first"}`)
	client.send(`{"jsonrpc":"2.0","id":2,"method":"second"}`)

	results := map[float64]any{}
	for range 2 {
		response := client.receive()
		results[response["id"].(float64)] = response["result"]
	}
	if results[1] != "first" || results[2] != "second" {
		t.Errorf("results = %v, want both requests to succeed", results)
	}
}

func TestCancelRequestCancelsHandlerContext(t *testing.T) {
	router := NewRouter()
	started := make(chan struct{})
	Handle(router, Method{Name: "wait"}, func(ctx context.Context, _ struct{}) (struct{}, error) {
		close(started)
		<-ctx.Done()
		return struct{}{}, NewError(Conflict, "canceled: %v", ctx.Err())
	})
	client := startConn(t, router)

	client.send(`{"jsonrpc":"2.0","id":"a","method":"wait"}`)
	<-started
	client.send(`{"jsonrpc":"2.0","method":"$/cancelRequest","params":{"id":"a"}}`)

	response := client.receive()
	if response["id"] != "a" {
		t.Errorf("id = %v, want a", response["id"])
	}
	if kind := errorKind(t, response); kind != string(Conflict) {
		t.Errorf("kind = %q, want %q", kind, Conflict)
	}
}

func TestDuplicateRequestIDIsRefused(t *testing.T) {
	router := NewRouter()
	release := make(chan struct{})
	Handle(router, Method{Name: "wait"}, func(_ context.Context, _ struct{}) (struct{}, error) {
		<-release
		return struct{}{}, nil
	})
	client := startConn(t, router)
	defer close(release)

	client.send(`{"jsonrpc":"2.0","id":1,"method":"wait"}`)
	client.send(`{"jsonrpc":"2.0","id":1,"method":"wait"}`)

	if code := errorCode(t, client.receive()); code != codeInvalidRequest {
		t.Errorf("code = %d, want %d", code, codeInvalidRequest)
	}
}

func TestPanicBecomesInternalError(t *testing.T) {
	router := NewRouter()
	Handle(router, Method{Name: "boom"}, func(_ context.Context, _ struct{}) (struct{}, error) {
		panic("boom")
	})
	client := startConn(t, router)

	client.send(`{"jsonrpc":"2.0","id":1,"method":"boom"}`)

	if code := errorCode(t, client.receive()); code != codeInternalError {
		t.Errorf("code = %d, want %d", code, codeInternalError)
	}
}

func TestErrorCarriesKindAndInstanceCode(t *testing.T) {
	router := NewRouter()
	Handle(router, Method{Name: "missing"}, func(_ context.Context, _ struct{}) (struct{}, error) {
		return struct{}{}, &Error{Kind: NotFound, Code: "NoSuchBucket", Message: "no bucket demo"}
	})
	client := startConn(t, router)

	client.send(`{"jsonrpc":"2.0","id":1,"method":"missing"}`)
	response := client.receive()

	if code := errorCode(t, response); code != codeServerError {
		t.Errorf("code = %d, want %d", code, codeServerError)
	}
	data := response["error"].(map[string]any)["data"].(map[string]any)
	if data["kind"] != string(NotFound) || data["code"] != "NoSuchBucket" {
		t.Errorf("data = %v, want kind notFound and code NoSuchBucket", data)
	}
}

func TestPublishReachesOnlySubscribers(t *testing.T) {
	client := startConn(t, NewRouter())
	conn := client.conn
	logA := Topic{Name: "instance.log", Key: "aws-emulator:9297"}
	logB := Topic{Name: "instance.log", Key: "aws-emulator:9298"}

	client.send(`{"jsonrpc":"2.0","id":1,"method":"subscribe","params":{"topic":"instance.log","key":"aws-emulator:9297"}}`)
	client.receive()

	if err := conn.Publish(logB, "line for B"); err != nil {
		t.Fatal(err)
	}
	if err := conn.Publish(logA, "line for A"); err != nil {
		t.Fatal(err)
	}

	got := client.receive()
	if got["method"] != "instance.log" || got["params"] != "line for A" {
		t.Errorf("got %v, want only the notification for A", got)
	}
	client.expectNothing()

	client.send(`{"jsonrpc":"2.0","id":2,"method":"unsubscribe","params":{"topic":"instance.log","key":"aws-emulator:9297"}}`)
	client.receive()
	if err := conn.Publish(logA, "after unsubscribe"); err != nil {
		t.Fatal(err)
	}
	client.expectNothing()
}

func TestSubscribeNeedsATopic(t *testing.T) {
	client := startConn(t, NewRouter())

	client.send(`{"jsonrpc":"2.0","id":1,"method":"subscribe","params":{"key":"x"}}`)

	if kind := errorKind(t, client.receive()); kind != string(Invalid) {
		t.Errorf("kind = %q, want %q", kind, Invalid)
	}
}

func TestServeReturnsAtEndOfInputAndCancelsHandlers(t *testing.T) {
	router := NewRouter()
	started := make(chan struct{})
	handlerCanceled := make(chan struct{})
	Handle(router, Method{Name: "wait"}, func(ctx context.Context, _ struct{}) (struct{}, error) {
		close(started)
		<-ctx.Done()
		close(handlerCanceled)
		return struct{}{}, nil
	})
	client := startConn(t, router)

	client.send(`{"jsonrpc":"2.0","id":1,"method":"wait"}`)
	<-started
	if err := client.input.Close(); err != nil {
		t.Fatal(err)
	}

	select {
	case err := <-client.served:
		if err != nil {
			t.Errorf("Serve returned %v, want nil at end of input", err)
		}
	case <-time.After(waitTime):
		t.Fatal("Serve didn't return at end of input")
	}
	select {
	case <-handlerCanceled:
	default:
		t.Error("Serve returned before the running handler was canceled")
	}
}

func TestServeReturnsWhenContextEnds(t *testing.T) {
	inReader, inWriter := io.Pipe()
	t.Cleanup(func() {
		_ = inWriter.Close()
	})
	conn := NewConn(NewRouter(), inReader, io.Discard)
	ctx, cancel := context.WithCancel(context.Background())

	served := make(chan error, 1)
	go func() {
		served <- conn.Serve(ctx)
	}()
	cancel()

	select {
	case err := <-served:
		if !errors.Is(err, context.Canceled) {
			t.Errorf("Serve returned %v, want context.Canceled", err)
		}
	case <-time.After(waitTime):
		t.Fatal("Serve didn't return when its context ended")
	}
}

func TestMethodsListsBuiltinsThenRegisteredMethods(t *testing.T) {
	router := NewRouter()
	Handle(router, Method{Name: "echo", Destructive: true}, func(_ context.Context, p echoParams) (echoResult, error) {
		return echoResult(p), nil
	})

	methods := router.Methods()

	var names []string
	for _, m := range methods {
		names = append(names, m.Name)
	}
	want := []string{"subscribe", "unsubscribe", "echo"}
	if !reflect.DeepEqual(names, want) {
		t.Fatalf("names = %v, want %v", names, want)
	}
	echo := methods[2]
	if !echo.Destructive {
		t.Error("echo lost its Destructive flag")
	}
	if echo.Params != reflect.TypeFor[echoParams]() || echo.Result != reflect.TypeFor[echoResult]() {
		t.Errorf("echo types = %v, %v; want echoParams, echoResult", echo.Params, echo.Result)
	}
}

func TestHandleRejectsBadNames(t *testing.T) {
	cases := map[string]string{
		"empty":     "",
		"reserved":  "$/cancelRequest",
		"builtin":   "subscribe",
		"duplicate": "echo",
	}
	for label, name := range cases {
		t.Run(label, func(t *testing.T) {
			router := newEchoRouter()
			defer func() {
				if recover() == nil {
					t.Errorf("Handle(%q) didn't panic", name)
				}
			}()
			Handle(router, Method{Name: name}, func(_ context.Context, _ struct{}) (struct{}, error) {
				return struct{}{}, nil
			})
		})
	}
}
