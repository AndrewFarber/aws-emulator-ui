// Package catalog knows what each release covers. In Phase 1 it holds only
// observations: operations an instance answered with 501 NotImplemented.
// Catalogs, built from each release's own models, arrive in Phase 2.
package catalog

import (
	"cmp"
	"slices"
	"sync"
	"time"

	"github.com/AndrewFarber/slipwork/src/engine/model"
)

// Observation is a 501 NotImplemented seen at runtime.
type Observation struct {
	Service   model.ServiceID `json:"service"`
	Operation string          `json:"operation"`
	// At is when the operation was last seen unimplemented.
	At time.Time `json:"at"`
}

// Observations holds what this engine run has seen, by key: a release
// ("aws-emulator@1.0.1036") when the instance's release is known, otherwise
// the instance ID (ontology rule 7). It is safe for concurrent use.
type Observations struct {
	mu sync.Mutex
	// byKey maps each key to its observations, by service and operation.
	byKey map[string]map[observed]Observation
}

// observed is the identity of an observation within one key.
type observed struct {
	service   model.ServiceID
	operation string
}

// NewObservations returns an empty store.
func NewObservations() *Observations {
	return &Observations{
		byKey: map[string]map[observed]Observation{},
	}
}

// Record adds an observation under key. A repeat of the same service and
// operation replaces the earlier one, so At is the latest time it was seen.
func (o *Observations) Record(key string, observation Observation) {
	o.mu.Lock()
	defer o.mu.Unlock()

	forKey, exists := o.byKey[key]
	if !exists {
		forKey = map[observed]Observation{}
		o.byKey[key] = forKey
	}
	identity := observed{service: observation.Service, operation: observation.Operation}
	forKey[identity] = observation
}

// List returns the observations under key, ordered by service, then operation.
func (o *Observations) List(key string) []Observation {
	o.mu.Lock()
	defer o.mu.Unlock()

	var list []Observation
	for _, observation := range o.byKey[key] {
		list = append(list, observation)
	}
	slices.SortFunc(list, func(a, b Observation) int {
		return cmp.Or(
			cmp.Compare(a.Service, b.Service),
			cmp.Compare(a.Operation, b.Operation),
		)
	})
	return list
}
