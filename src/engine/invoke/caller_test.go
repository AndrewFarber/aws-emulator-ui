package invoke

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/model"
)

const testCloud model.Cloud = "test"

// testConn is a connection of the test cloud.
type testConn struct{}

func (testConn) Cloud() model.Cloud { return testCloud }

// testInstance is an external instance with an optional known release.
type testInstance struct {
	id      instance.ID
	release instance.Release
}

func (i *testInstance) ID() instance.ID               { return i.id }
func (i *testInstance) Ownership() instance.Ownership { return instance.External }
func (i *testInstance) Release() instance.Release     { return i.release }
func (i *testInstance) Logs() *instance.LogBuffer     { return nil }
func (i *testInstance) Stop(context.Context) error    { return instance.ErrExternal }
func (i *testInstance) Status(context.Context) instance.Status {
	return instance.Status{ID: i.id, Ownership: instance.External}
}

func (i *testInstance) Conn(context.Context) (instance.Conn, error) {
	return testConn{}, nil
}

// testDriver attaches testInstances; those on port 9500 have a known release.
type testDriver struct{}

func (testDriver) Info() instance.ProductInfo {
	return instance.ProductInfo{Product: "test-emulator", Cloud: testCloud}
}

func (testDriver) Start(context.Context, instance.Spec) (instance.Instance, error) {
	return nil, instance.ErrNoBinary
}

func (testDriver) Discover(context.Context) ([]instance.Spec, error) {
	return nil, nil
}

func (testDriver) Attach(_ context.Context, s instance.Spec) (instance.Instance, error) {
	id, err := instance.NewID("test-emulator", s.Port)
	if err != nil {
		return nil, err
	}
	attached := &testInstance{id: id}
	if s.Port == 9500 {
		attached.release = instance.Release{Product: "test-emulator", Version: "1.0"}
	}
	return attached, nil
}

// testInvoker answers "Echo" with its input, and fails "Missing" with a 501.
type testInvoker struct{}

func (testInvoker) Cloud() model.Cloud          { return testCloud }
func (testInvoker) Services() []model.ServiceID { return []model.ServiceID{"widgets"} }

func (testInvoker) Invoke(_ context.Context, _ instance.Conn, c Call) (Result, error) {
	if c.Operation == "Missing" {
		return Result{}, &InstanceError{Status: 501, Code: "NotImplemented", Message: "not implemented"}
	}
	return Result{Output: c.Input}, nil
}

// newTestCaller returns a Caller with test instances on ports 9500 (known
// release) and 9501 (unknown release).
func newTestCaller(t *testing.T) (*Caller, *catalog.Observations) {
	t.Helper()
	registry := instance.NewRegistry(testDriver{})
	for _, port := range []int{9500, 9501} {
		if _, err := registry.Attach(context.Background(), "test-emulator", instance.Spec{Port: port}); err != nil {
			t.Fatal(err)
		}
	}
	observations := catalog.NewObservations()
	return NewCaller(registry, observations, testInvoker{}), observations
}

func TestCallReachesTheInvokerForTheInstancesCloud(t *testing.T) {
	caller, _ := newTestCaller(t)

	result, err := caller.Call(context.Background(), Call{
		Instance:  "test-emulator:9500",
		Service:   "widgets",
		Operation: "Echo",
		Input:     json.RawMessage(`{"Name":"one"}`),
	})
	if err != nil {
		t.Fatal(err)
	}
	if string(result.Output) != `{"Name":"one"}` {
		t.Errorf("output = %s, want the echoed input", result.Output)
	}
}

func TestCallToAnUnknownInstanceFails(t *testing.T) {
	caller, _ := newTestCaller(t)

	_, err := caller.Call(context.Background(), Call{Instance: "test-emulator:9599", Service: "widgets", Operation: "Echo"})
	if !errors.Is(err, instance.ErrUnknownInstance) {
		t.Errorf("err = %v, want ErrUnknownInstance", err)
	}
}

func TestCallWithNoInvokerForTheCloudFails(t *testing.T) {
	registry := instance.NewRegistry(testDriver{})
	if _, err := registry.Attach(context.Background(), "test-emulator", instance.Spec{Port: 9500}); err != nil {
		t.Fatal(err)
	}
	caller := NewCaller(registry, catalog.NewObservations())

	_, err := caller.Call(context.Background(), Call{Instance: "test-emulator:9500", Service: "widgets", Operation: "Echo"})
	if !errors.Is(err, ErrNoInvoker) {
		t.Errorf("err = %v, want ErrNoInvoker", err)
	}
}

func TestUnsupportedCallIsObservedUnderTheRelease(t *testing.T) {
	caller, observations := newTestCaller(t)

	_, err := caller.Call(context.Background(), Call{Instance: "test-emulator:9500", Service: "widgets", Operation: "Missing"})

	var instanceErr *InstanceError
	if !errors.As(err, &instanceErr) || !instanceErr.Unsupported() {
		t.Fatalf("err = %v, want an unsupported InstanceError", err)
	}
	observed := observations.List("test-emulator@1.0")
	if len(observed) != 1 || observed[0].Operation != "Missing" {
		t.Errorf("observations under the release = %+v, want Missing", observed)
	}
}

func TestUnsupportedCallWithAnUnknownReleaseIsObservedUnderTheInstance(t *testing.T) {
	caller, observations := newTestCaller(t)

	_, _ = caller.Call(context.Background(), Call{Instance: "test-emulator:9501", Service: "widgets", Operation: "Missing"})

	if observed := observations.List("test-emulator:9501"); len(observed) != 1 {
		t.Errorf("observations under the instance = %+v, want one", observed)
	}
}

func TestNewCallerRefusesTwoInvokersForOneCloud(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Error("NewCaller with two invokers for one cloud didn't panic")
		}
	}()
	NewCaller(instance.NewRegistry(), catalog.NewObservations(), testInvoker{}, testInvoker{})
}
