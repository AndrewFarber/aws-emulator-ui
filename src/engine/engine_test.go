package engine

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sync"
	"testing"
	"time"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/invoke"
	"github.com/AndrewFarber/slipwork/src/engine/model"
	"github.com/AndrewFarber/slipwork/src/engine/rpc"
)

const testCloud model.Cloud = "test"

// testInstance is a managed or external instance with no process behind it.
type testInstance struct {
	id        instance.ID
	ownership instance.Ownership
	logs      *instance.LogBuffer

	mu      sync.Mutex
	running bool
}

func (i *testInstance) ID() instance.ID               { return i.id }
func (i *testInstance) Ownership() instance.Ownership { return i.ownership }
func (i *testInstance) Release() instance.Release     { return instance.Release{} }
func (i *testInstance) Logs() *instance.LogBuffer     { return i.logs }

func (i *testInstance) Conn(context.Context) (instance.Conn, error) {
	return testConn{}, nil
}

func (i *testInstance) Status(context.Context) instance.Status {
	i.mu.Lock()
	defer i.mu.Unlock()
	status := instance.Status{ID: i.id, Product: i.id.Product(), Port: i.id.Port(), Ownership: i.ownership, ReleaseBasis: instance.Unknown}
	if i.ownership == instance.Managed {
		state := instance.Stopped
		if i.running {
			state = instance.Running
		}
		status.Process = &instance.ProcessStatus{State: state}
	}
	return status
}

func (i *testInstance) Stop(context.Context) error {
	if i.ownership == instance.External {
		return fmt.Errorf("%s: %w", i.id, instance.ErrExternal)
	}
	i.mu.Lock()
	defer i.mu.Unlock()
	i.running = false
	return nil
}

type testConn struct{}

func (testConn) Cloud() model.Cloud { return testCloud }

type testDriver struct{}

func (testDriver) Info() instance.ProductInfo {
	return instance.ProductInfo{Product: "test-emulator", Cloud: testCloud, Name: "Test", CanManage: true}
}

func (testDriver) Discover(context.Context) ([]instance.Spec, error) { return nil, nil }

func (testDriver) Start(_ context.Context, s instance.Spec) (instance.Instance, error) {
	id, err := instance.NewID("test-emulator", s.Port)
	if err != nil {
		return nil, err
	}
	return &testInstance{id: id, ownership: instance.Managed, logs: instance.NewLogBuffer(100), running: true}, nil
}

func (testDriver) Attach(_ context.Context, s instance.Spec) (instance.Instance, error) {
	id, err := instance.NewID("test-emulator", s.Port)
	if err != nil {
		return nil, err
	}
	return &testInstance{id: id, ownership: instance.External}, nil
}

// testInvoker echoes "Echo", and fails "Missing" (501) and "Lost" (404).
type testInvoker struct{}

func (testInvoker) Cloud() model.Cloud          { return testCloud }
func (testInvoker) Services() []model.ServiceID { return []model.ServiceID{"widgets"} }

func (testInvoker) Invoke(_ context.Context, _ instance.Conn, c invoke.Call) (invoke.Result, error) {
	switch c.Operation {
	case "Missing":
		return invoke.Result{}, &invoke.InstanceError{Status: 501, Code: "NotImplemented", Message: "not implemented"}
	case "Lost":
		return invoke.Result{}, &invoke.InstanceError{Status: 404, Code: "NoSuchWidget", Message: "no widget"}
	}
	return invoke.Result{Output: c.Input}, nil
}

// client drives an Engine over pipes, as the desktop app will.
type client struct {
	t        *testing.T
	input    *io.PipeWriter
	nextID   int
	messages chan map[string]any
	engine   *Engine
	registry *instance.Registry
}

func startEngine(t *testing.T) *client {
	t.Helper()
	registry := instance.NewRegistry(testDriver{})
	observations := catalog.NewObservations()
	caller := invoke.NewCaller(registry, observations, testInvoker{})
	eng := New("test", registry, caller, observations, testCatalogs(t))
	router := rpc.NewRouter()
	eng.Register(router)

	inReader, inWriter := io.Pipe()
	outReader, outWriter := io.Pipe()
	c := &client{t: t, input: inWriter, messages: make(chan map[string]any, 64), engine: eng, registry: registry}

	go func() {
		_ = eng.Serve(context.Background(), router, inReader, outWriter)
		_ = outWriter.Close()
	}()
	go func() {
		scanner := bufio.NewScanner(outReader)
		for scanner.Scan() {
			var message map[string]any
			if err := json.Unmarshal(scanner.Bytes(), &message); err != nil {
				t.Errorf("engine wrote invalid JSON: %v", err)
				return
			}
			c.messages <- message
		}
	}()
	t.Cleanup(func() { _ = inWriter.Close() })
	return c
}

// request sends a request and returns its response, skipping notifications.
func (c *client) request(method string, params any) map[string]any {
	c.t.Helper()
	c.nextID++
	encoded, err := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": c.nextID, "method": method, "params": params})
	if err != nil {
		c.t.Fatal(err)
	}
	if _, err := c.input.Write(append(encoded, '\n')); err != nil {
		c.t.Fatal(err)
	}
	for {
		message := c.next()
		if message["id"] == float64(c.nextID) {
			return message
		}
	}
}

// next returns the next message from the engine.
func (c *client) next() map[string]any {
	c.t.Helper()
	select {
	case message := <-c.messages:
		return message
	case <-time.After(2 * time.Second):
		c.t.Fatal("no message from the engine")
		return nil
	}
}

func resultOf(t *testing.T, response map[string]any) any {
	t.Helper()
	if response["error"] != nil {
		t.Fatalf("error response %v", response["error"])
	}
	return response["result"]
}

// errorData returns a response's error kind and code.
func errorData(t *testing.T, response map[string]any) (kind, code string) {
	t.Helper()
	failure, ok := response["error"].(map[string]any)
	if !ok {
		t.Fatalf("expected an error response, got %v", response)
	}
	data, _ := failure["data"].(map[string]any)
	kind, _ = data["kind"].(string)
	code, _ = data["code"].(string)
	return kind, code
}

func TestHelloListsMethodsWithTheirFlags(t *testing.T) {
	c := startEngine(t)

	result := resultOf(t, c.request("engine.hello", map[string]any{"protocol": ProtocolVersion, "client": "test"})).(map[string]any)

	flags := map[string]map[string]any{}
	for _, m := range result["methods"].([]any) {
		method := m.(map[string]any)
		flags[method["name"].(string)] = method
	}
	for _, name := range []string{"subscribe", "engine.hello", "instances.list", "instances.start", "call"} {
		if flags[name] == nil {
			t.Errorf("hello doesn't list %s", name)
		}
	}
	if flags["instances.stop"]["destructive"] != true {
		t.Error("instances.stop isn't marked destructive")
	}
	products := result["products"].([]any)
	if len(products) != 1 || products[0].(map[string]any)["product"] != "test-emulator" {
		t.Errorf("products = %v, want test-emulator", products)
	}
}

func TestHelloRefusesAnotherProtocol(t *testing.T) {
	c := startEngine(t)

	response := c.request("engine.hello", map[string]any{"protocol": ProtocolVersion + 1})

	if kind, _ := errorData(t, response); kind != string(rpc.Invalid) {
		t.Errorf("kind = %q, want invalid", kind)
	}
}

func TestInstancesStartListAndStop(t *testing.T) {
	c := startEngine(t)

	started := resultOf(t, c.request("instances.start", map[string]any{"product": "test-emulator", "port": 9601})).(map[string]any)
	if started["ownership"] != "managed" {
		t.Errorf("started = %v, want managed", started)
	}

	listed := resultOf(t, c.request("instances.list", nil)).([]any)
	if len(listed) != 1 || listed[0].(map[string]any)["id"] != "test-emulator:9601" {
		t.Errorf("list = %v, want the started instance", listed)
	}

	stopped := resultOf(t, c.request("instances.stop", map[string]any{"instance": "test-emulator:9601"})).(map[string]any)
	process := stopped["process"].(map[string]any)
	if process["state"] != "stopped" {
		t.Errorf("after stop, process = %v, want stopped", process)
	}
}

func TestErrorsCarryTheOntologysKinds(t *testing.T) {
	c := startEngine(t)
	resultOf(t, c.request("instances.attach", map[string]any{"product": "test-emulator", "port": 9602}))

	cases := []struct {
		label  string
		method string
		params map[string]any
		kind   rpc.ErrorKind
	}{
		{"stopping an external instance", "instances.stop", map[string]any{"instance": "test-emulator:9602"}, rpc.Conflict},
		{"logs of an external instance", "instances.logs", map[string]any{"instance": "test-emulator:9602", "after": -1}, rpc.Conflict},
		{"starting on a held port", "instances.start", map[string]any{"product": "test-emulator", "port": 9602}, rpc.Conflict},
		{"an unknown instance", "instances.stop", map[string]any{"instance": "test-emulator:9699"}, rpc.NotFound},
		{"an unknown product", "instances.start", map[string]any{"product": "other", "port": 9603}, rpc.NotFound},
		{"a malformed instance ID", "instances.stop", map[string]any{"instance": "nine"}, rpc.Invalid},
	}
	for _, tc := range cases {
		kind, _ := errorData(t, c.request(tc.method, tc.params))
		if kind != string(tc.kind) {
			t.Errorf("%s: kind = %q, want %q", tc.label, kind, tc.kind)
		}
	}
}

func TestCallsMapInstanceErrors(t *testing.T) {
	c := startEngine(t)
	resultOf(t, c.request("instances.attach", map[string]any{"product": "test-emulator", "port": 9604}))
	call := func(operation string) map[string]any {
		return c.request("call", map[string]any{
			"instance": "test-emulator:9604", "service": "widgets", "operation": operation, "input": map[string]any{"Name": "a"},
		})
	}

	echoed := resultOf(t, call("Echo")).(map[string]any)
	if echoed["output"].(map[string]any)["Name"] != "a" {
		t.Errorf("Echo = %v, want the input back", echoed)
	}
	if kind, code := errorData(t, call("Missing")); kind != string(rpc.Unsupported) || code != "NotImplemented" {
		t.Errorf("a 501 = %s %s, want unsupported NotImplemented", kind, code)
	}
	if kind, code := errorData(t, call("Lost")); kind != string(rpc.NotFound) || code != "NoSuchWidget" {
		t.Errorf("a 404 = %s %s, want notFound NoSuchWidget", kind, code)
	}
}

func TestLogLinesReachSubscribers(t *testing.T) {
	c := startEngine(t)
	resultOf(t, c.request("instances.start", map[string]any{"product": "test-emulator", "port": 9605}))
	resultOf(t, c.request("subscribe", map[string]any{"topic": "instance.log", "key": "test-emulator:9605"}))

	started, err := c.registry.Get("test-emulator:9605")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := started.Logs().Write([]byte("hello from the instance\n")); err != nil {
		t.Fatal(err)
	}

	for {
		message := c.next()
		if message["method"] != "instance.log" {
			continue
		}
		params := message["params"].(map[string]any)
		lines := params["lines"].([]any)
		text := lines[len(lines)-1].(map[string]any)["text"]
		if params["instance"] != "test-emulator:9605" || text != "hello from the instance" {
			t.Errorf("notification = %v, want the written line", params)
		}
		return
	}
}

func TestInstanceLogsReturnsKeptLines(t *testing.T) {
	c := startEngine(t)
	resultOf(t, c.request("instances.start", map[string]any{"product": "test-emulator", "port": 9606}))
	started, err := c.registry.Get("test-emulator:9606")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := started.Logs().Write([]byte("one\ntwo\n")); err != nil {
		t.Fatal(err)
	}

	result := resultOf(t, c.request("instances.logs", map[string]any{"instance": "test-emulator:9606", "after": 0})).(map[string]any)

	lines := result["lines"].([]any)
	if len(lines) != 1 || lines[0].(map[string]any)["text"] != "two" || result["epoch"] == "" {
		t.Errorf("logs after 0 = %v, want only line two and an epoch", result)
	}
}

func TestToRPCErrorPassesThroughUnknownErrors(t *testing.T) {
	plain := errors.New("disk on fire")
	if got := ToRPCError(plain); !errors.Is(got, plain) {
		t.Errorf("ToRPCError(plain) = %v, want it unchanged", got)
	}
	if ToRPCError(nil) != nil {
		t.Error("ToRPCError(nil) isn't nil")
	}
}
