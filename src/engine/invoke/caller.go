package invoke

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/model"
)

// Caller sends calls: it finds the instance, picks the invoker for the
// instance's cloud, and records each 501 as an observation.
type Caller struct {
	registry     *instance.Registry
	observations *catalog.Observations
	invokers     map[model.Cloud]Invoker
}

// NewCaller returns a Caller that finds instances in registry and records
// observations in observations. It panics if two invokers claim one cloud,
// which is a programming mistake found at startup.
func NewCaller(registry *instance.Registry, observations *catalog.Observations, invokers ...Invoker) *Caller {
	c := &Caller{
		registry:     registry,
		observations: observations,
		invokers:     map[model.Cloud]Invoker{},
	}
	for _, invoker := range invokers {
		cloud := invoker.Cloud()
		if _, exists := c.invokers[cloud]; exists {
			panic(fmt.Sprintf("invoke: two invokers for cloud %q", cloud))
		}
		c.invokers[cloud] = invoker
	}
	return c
}

// Call sends the call to its instance and returns the instance's output.
func (c *Caller) Call(ctx context.Context, call Call) (Result, error) {
	callee, err := c.registry.Get(call.Instance)
	if err != nil {
		return Result{}, err
	}
	conn, err := callee.Conn(ctx)
	if err != nil {
		return Result{}, fmt.Errorf("reach %s: %w", call.Instance, err)
	}
	invoker, found := c.invokers[conn.Cloud()]
	if !found {
		return Result{}, fmt.Errorf("%s speaks %q: %w", call.Instance, conn.Cloud(), ErrNoInvoker)
	}

	result, err := invoker.Invoke(ctx, conn, call)

	var instanceErr *InstanceError
	if errors.As(err, &instanceErr) && instanceErr.Unsupported() {
		c.observations.Record(ObservationKey(callee), catalog.Observation{
			Service:   call.Service,
			Operation: call.Operation,
			At:        time.Now().UTC(),
		})
	}
	return result, err
}

// ObservationKey is where an instance's observations are kept: its release
// when known, so instances of one release share them, otherwise the
// instance's own ID (ontology rule 7).
func ObservationKey(callee instance.Instance) string {
	release := callee.Release()
	if release.Version != "" {
		return release.String()
	}
	return string(callee.ID())
}
