package instance

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"
	"sync"
)

// Registry holds the instances the engine knows, by ID, and the drivers that
// make them. It is the only place instances are created (ontology rule 3).
// It enforces:
//
//   - one instance per port;
//   - an external instance is never stopped or replaced;
//   - Shutdown stops managed instances only.
//
// A Registry is safe for concurrent use.
type Registry struct {
	drivers map[Product]Driver

	// mu guards instances. Start and Attach hold it while the driver works,
	// so two calls can't claim the same port at once.
	mu        sync.Mutex
	instances map[ID]Instance
}

// NewRegistry returns a Registry using the given drivers, one per product.
// It panics if two drivers claim the same product, which is a programming
// mistake found at startup.
func NewRegistry(drivers ...Driver) *Registry {
	r := &Registry{
		drivers:   map[Product]Driver{},
		instances: map[ID]Instance{},
	}
	for _, d := range drivers {
		product := d.Info().Product
		if _, exists := r.drivers[product]; exists {
			panic(fmt.Sprintf("instance: two drivers for product %q", product))
		}
		r.drivers[product] = d
	}
	return r
}

// Products describes the products the registry has drivers for, by name.
func (r *Registry) Products() []ProductInfo {
	var products []ProductInfo
	for _, d := range r.drivers {
		products = append(products, d.Info())
	}
	slices.SortFunc(products, func(a, b ProductInfo) int {
		return cmp.Compare(a.Product, b.Product)
	})
	return products
}

// Start runs a new managed instance of product p. A stopped managed instance
// on the same port is replaced; anything else on the port is ErrPortInUse.
func (r *Registry) Start(ctx context.Context, p Product, s Spec) (Instance, error) {
	driver, err := r.driver(p)
	if err != nil {
		return nil, err
	}
	id, err := NewID(p, s.Port)
	if err != nil {
		return nil, err
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	if existing, found := r.onPort(s.Port); found {
		if !canReplace(ctx, existing, id) {
			return nil, fmt.Errorf("port %d: %s holds it: %w", s.Port, existing.ID(), ErrPortInUse)
		}
	}

	started, err := driver.Start(ctx, s)
	if err != nil {
		return nil, fmt.Errorf("start %s: %w", id, err)
	}
	r.instances[id] = started
	return started, nil
}

// canReplace reports whether Start may replace existing with a new instance
// with the given ID: only a managed instance whose process has ended.
func canReplace(ctx context.Context, existing Instance, id ID) bool {
	if existing.ID() != id {
		return false
	}
	if existing.Ownership() != Managed {
		return false
	}
	process := existing.Status(ctx).Process
	return process == nil || !process.Active()
}

// Attach returns the external instance of product p on the port, adding it
// if the registry doesn't hold it yet. Attaching to a port that already holds
// a different instance is ErrPortInUse.
func (r *Registry) Attach(ctx context.Context, p Product, s Spec) (Instance, error) {
	driver, err := r.driver(p)
	if err != nil {
		return nil, err
	}
	id, err := NewID(p, s.Port)
	if err != nil {
		return nil, err
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	if existing, found := r.onPort(s.Port); found {
		if existing.ID() == id {
			return existing, nil
		}
		return nil, fmt.Errorf("port %d: %s holds it: %w", s.Port, existing.ID(), ErrPortInUse)
	}

	attached, err := driver.Attach(ctx, s)
	if err != nil {
		return nil, fmt.Errorf("attach %s: %w", id, err)
	}
	r.instances[id] = attached
	return attached, nil
}

// Discover asks every driver for running instances and attaches the ones on
// ports the registry doesn't hold yet. It attaches what it can and returns
// the errors of the rest together.
func (r *Registry) Discover(ctx context.Context) error {
	var errs []error
	for _, info := range r.Products() {
		specs, err := r.drivers[info.Product].Discover(ctx)
		if err != nil {
			errs = append(errs, fmt.Errorf("discover %s: %w", info.Product, err))
			continue
		}
		for _, s := range specs {
			if r.holdsPort(s.Port) {
				continue
			}
			if _, err := r.Attach(ctx, info.Product, s); err != nil {
				errs = append(errs, err)
			}
		}
	}
	return errors.Join(errs...)
}

// Get returns the instance with the ID, or ErrUnknownInstance.
func (r *Registry) Get(id ID) (Instance, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	found, ok := r.instances[id]
	if !ok {
		return nil, fmt.Errorf("%s: %w", id, ErrUnknownInstance)
	}
	return found, nil
}

// List returns the status of every instance, ordered by port. It checks each
// instance's health at the same time; ctx bounds the checks.
func (r *Registry) List(ctx context.Context) []Status {
	instances := r.snapshot()

	statuses := make([]Status, len(instances))
	var wg sync.WaitGroup
	for i, inst := range instances {
		wg.Go(func() {
			statuses[i] = inst.Status(ctx)
		})
	}
	wg.Wait()

	slices.SortFunc(statuses, func(a, b Status) int {
		return cmp.Compare(a.Port, b.Port)
	})
	return statuses
}

// Forget removes an instance from the registry. An external instance keeps
// running; a managed one must be stopped first (ErrManaged).
func (r *Registry) Forget(ctx context.Context, id ID) error {
	found, err := r.Get(id)
	if err != nil {
		return err
	}
	if found.Ownership() == Managed {
		process := found.Status(ctx).Process
		if process != nil && process.Active() {
			return fmt.Errorf("%s: stop it before forgetting it: %w", id, ErrManaged)
		}
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.instances, id)
	return nil
}

// Shutdown stops every managed instance, all at once, and waits for them.
// External instances are left running. It returns the errors of the stops
// that failed; an instance that was already stopped is not an error.
func (r *Registry) Shutdown(ctx context.Context) error {
	var managed []Instance
	for _, inst := range r.snapshot() {
		if inst.Ownership() == Managed {
			managed = append(managed, inst)
		}
	}

	errs := make([]error, len(managed))
	var wg sync.WaitGroup
	for i, inst := range managed {
		wg.Go(func() {
			err := inst.Stop(ctx)
			if err != nil && !errors.Is(err, ErrNotRunning) {
				errs[i] = fmt.Errorf("stop %s: %w", inst.ID(), err)
			}
		})
	}
	wg.Wait()
	return errors.Join(errs...)
}

func (r *Registry) driver(p Product) (Driver, error) {
	found, ok := r.drivers[p]
	if !ok {
		return nil, fmt.Errorf("%q: %w", p, ErrUnknownProduct)
	}
	return found, nil
}

// onPort returns the instance on the port, if any. Call it with mu held.
func (r *Registry) onPort(port int) (Instance, bool) {
	for id, inst := range r.instances {
		if id.Port() == port {
			return inst, true
		}
	}
	return nil, false
}

// holdsPort reports whether any instance is on the port.
func (r *Registry) holdsPort(port int) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	_, found := r.onPort(port)
	return found
}

// snapshot copies the instances, so callers can use them without holding mu.
func (r *Registry) snapshot() []Instance {
	r.mu.Lock()
	defer r.mu.Unlock()
	return slices.Collect(maps.Values(r.instances))
}
