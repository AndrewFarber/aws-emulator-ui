package instance

import (
	"context"
	"errors"
	"sync"
	"testing"

	"github.com/AndrewFarber/slipwork/src/engine/model"
)

// fakeInstance is an Instance with no process behind it.
type fakeInstance struct {
	id        ID
	ownership Ownership

	mu sync.Mutex
	// process is the managed instance's process; nil for an external one.
	process *ProcessStatus
	stops   int
}

func (f *fakeInstance) ID() ID               { return f.id }
func (f *fakeInstance) Ownership() Ownership { return f.ownership }
func (f *fakeInstance) Logs() *LogBuffer     { return nil }
func (f *fakeInstance) Release() Release     { return Release{} }

func (f *fakeInstance) Status(context.Context) Status {
	f.mu.Lock()
	defer f.mu.Unlock()

	status := Status{ID: f.id, Port: f.id.Port(), Ownership: f.ownership}
	if f.process != nil {
		process := *f.process
		status.Process = &process
	}
	return status
}

func (f *fakeInstance) Stop(context.Context) error {
	f.mu.Lock()
	defer f.mu.Unlock()

	if f.process == nil {
		return ErrExternal
	}
	if !f.process.Active() {
		return ErrNotRunning
	}
	f.process.State = Stopped
	f.stops++
	return nil
}

func (f *fakeInstance) Conn(context.Context) (Conn, error) {
	return nil, errors.New("fake instances have no connection")
}

func (f *fakeInstance) running() bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.process != nil && f.process.Active()
}

// fakeDriver makes fakeInstances for one product.
type fakeDriver struct {
	product  Product
	discover []Spec
}

func (d *fakeDriver) Info() ProductInfo {
	return ProductInfo{Product: d.product, Cloud: model.Cloud("test"), Name: "Fake", CanManage: true}
}

func (d *fakeDriver) Start(_ context.Context, s Spec) (Instance, error) {
	id, err := NewID(d.product, s.Port)
	if err != nil {
		return nil, err
	}
	return &fakeInstance{id: id, ownership: Managed, process: &ProcessStatus{State: Running}}, nil
}

func (d *fakeDriver) Attach(_ context.Context, s Spec) (Instance, error) {
	id, err := NewID(d.product, s.Port)
	if err != nil {
		return nil, err
	}
	return &fakeInstance{id: id, ownership: External}, nil
}

func (d *fakeDriver) Discover(context.Context) ([]Spec, error) {
	return d.discover, nil
}

func newTestRegistry() *Registry {
	return NewRegistry(&fakeDriver{product: "alpha"}, &fakeDriver{product: "beta"})
}

func TestStartedInstanceIsListedAndFound(t *testing.T) {
	r := newTestRegistry()
	ctx := context.Background()

	started, err := r.Start(ctx, "alpha", Spec{Port: 9301})
	if err != nil {
		t.Fatal(err)
	}

	found, err := r.Get("alpha:9301")
	if err != nil {
		t.Fatal(err)
	}
	if found != started {
		t.Error("Get returned a different instance from Start")
	}
	statuses := r.List(ctx)
	if len(statuses) != 1 || statuses[0].Ownership != Managed {
		t.Errorf("List = %+v, want one managed instance", statuses)
	}
}

func TestStartRefusesAHeldPort(t *testing.T) {
	r := newTestRegistry()
	ctx := context.Background()

	if _, err := r.Attach(ctx, "alpha", Spec{Port: 9302}); err != nil {
		t.Fatal(err)
	}
	if _, err := r.Start(ctx, "alpha", Spec{Port: 9302}); !errors.Is(err, ErrPortInUse) {
		t.Errorf("Start over an external instance: %v, want ErrPortInUse", err)
	}

	if _, err := r.Start(ctx, "alpha", Spec{Port: 9303}); err != nil {
		t.Fatal(err)
	}
	if _, err := r.Start(ctx, "alpha", Spec{Port: 9303}); !errors.Is(err, ErrPortInUse) {
		t.Errorf("Start over a running managed instance: %v, want ErrPortInUse", err)
	}
	if _, err := r.Start(ctx, "beta", Spec{Port: 9303}); !errors.Is(err, ErrPortInUse) {
		t.Errorf("Start of another product on a held port: %v, want ErrPortInUse", err)
	}
}

func TestStartReplacesAStoppedManagedInstance(t *testing.T) {
	r := newTestRegistry()
	ctx := context.Background()

	first, err := r.Start(ctx, "alpha", Spec{Port: 9304})
	if err != nil {
		t.Fatal(err)
	}
	if err := first.Stop(ctx); err != nil {
		t.Fatal(err)
	}

	second, err := r.Start(ctx, "alpha", Spec{Port: 9304})
	if err != nil {
		t.Fatalf("Start after a stop: %v", err)
	}
	if second == first {
		t.Error("Start after a stop returned the stopped instance")
	}
}

func TestAttachReturnsTheSameInstanceAndRefusesOtherProducts(t *testing.T) {
	r := newTestRegistry()
	ctx := context.Background()

	first, err := r.Attach(ctx, "alpha", Spec{Port: 9305})
	if err != nil {
		t.Fatal(err)
	}
	again, err := r.Attach(ctx, "alpha", Spec{Port: 9305})
	if err != nil {
		t.Fatal(err)
	}
	if again != first {
		t.Error("a second Attach made a new instance")
	}
	if _, err := r.Attach(ctx, "beta", Spec{Port: 9305}); !errors.Is(err, ErrPortInUse) {
		t.Errorf("Attach of another product on a held port: %v, want ErrPortInUse", err)
	}
}

func TestDiscoverAttachesOnlyPortsNotHeld(t *testing.T) {
	driver := &fakeDriver{product: "alpha", discover: []Spec{{Port: 9306}, {Port: 9307}}}
	r := NewRegistry(driver)
	ctx := context.Background()

	managed, err := r.Start(ctx, "alpha", Spec{Port: 9306})
	if err != nil {
		t.Fatal(err)
	}
	if err := r.Discover(ctx); err != nil {
		t.Fatal(err)
	}

	held, err := r.Get("alpha:9306")
	if err != nil {
		t.Fatal(err)
	}
	if held != managed {
		t.Error("Discover replaced the managed instance on 9306")
	}
	discovered, err := r.Get("alpha:9307")
	if err != nil {
		t.Fatalf("Discover didn't attach 9307: %v", err)
	}
	if discovered.Ownership() != External {
		t.Errorf("discovered instance is %s, want external", discovered.Ownership())
	}
}

func TestForgetRefusesARunningManagedInstance(t *testing.T) {
	r := newTestRegistry()
	ctx := context.Background()

	if _, err := r.Attach(ctx, "alpha", Spec{Port: 9308}); err != nil {
		t.Fatal(err)
	}
	if err := r.Forget(ctx, "alpha:9308"); err != nil {
		t.Errorf("Forget of an external instance: %v", err)
	}

	managed, err := r.Start(ctx, "alpha", Spec{Port: 9309})
	if err != nil {
		t.Fatal(err)
	}
	if err := r.Forget(ctx, "alpha:9309"); !errors.Is(err, ErrManaged) {
		t.Errorf("Forget of a running managed instance: %v, want ErrManaged", err)
	}
	if err := managed.Stop(ctx); err != nil {
		t.Fatal(err)
	}
	if err := r.Forget(ctx, "alpha:9309"); err != nil {
		t.Errorf("Forget of a stopped managed instance: %v", err)
	}
	if len(r.List(ctx)) != 0 {
		t.Errorf("List after forgetting both = %+v, want empty", r.List(ctx))
	}
}

func TestShutdownStopsOnlyManagedInstances(t *testing.T) {
	r := newTestRegistry()
	ctx := context.Background()

	managed, err := r.Start(ctx, "alpha", Spec{Port: 9310})
	if err != nil {
		t.Fatal(err)
	}
	stopped, err := r.Start(ctx, "alpha", Spec{Port: 9311})
	if err != nil {
		t.Fatal(err)
	}
	if err := stopped.Stop(ctx); err != nil {
		t.Fatal(err)
	}
	external, err := r.Attach(ctx, "beta", Spec{Port: 9312})
	if err != nil {
		t.Fatal(err)
	}

	if err := r.Shutdown(ctx); err != nil {
		t.Fatalf("Shutdown: %v (an already stopped instance is not an error)", err)
	}

	if managed.(*fakeInstance).running() {
		t.Error("Shutdown left the managed instance running")
	}
	if stops := external.(*fakeInstance).stops; stops != 0 {
		t.Errorf("Shutdown stopped the external instance %d times, want never", stops)
	}
}

func TestUnknownProductAndInstance(t *testing.T) {
	r := newTestRegistry()
	ctx := context.Background()

	if _, err := r.Start(ctx, "gamma", Spec{Port: 9313}); !errors.Is(err, ErrUnknownProduct) {
		t.Errorf("Start of an unknown product: %v, want ErrUnknownProduct", err)
	}
	if _, err := r.Get("alpha:9314"); !errors.Is(err, ErrUnknownInstance) {
		t.Errorf("Get of an unknown instance: %v, want ErrUnknownInstance", err)
	}
	if err := r.Forget(ctx, "alpha:9314"); !errors.Is(err, ErrUnknownInstance) {
		t.Errorf("Forget of an unknown instance: %v, want ErrUnknownInstance", err)
	}
}

func TestNewRegistryRefusesTwoDriversForOneProduct(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Error("NewRegistry with two drivers for one product didn't panic")
		}
	}()
	NewRegistry(&fakeDriver{product: "alpha"}, &fakeDriver{product: "alpha"})
}

func TestProductsAreSortedByName(t *testing.T) {
	r := NewRegistry(&fakeDriver{product: "beta"}, &fakeDriver{product: "alpha"})

	products := r.Products()

	if len(products) != 2 || products[0].Product != "alpha" || products[1].Product != "beta" {
		t.Errorf("Products = %+v, want alpha then beta", products)
	}
}
