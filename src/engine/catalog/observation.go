package catalog

import (
	"cmp"
	"slices"
	"sync"
	"time"

	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/model"
)

// Observation is a 501 NotImplemented seen at runtime.
type Observation struct {
	Service   model.ServiceID `json:"service"`
	Operation string          `json:"operation"`
	// At is when the operation was last seen unimplemented.
	At time.Time `json:"at"`
	// Refused is the input the 501 named, when it named one; then the
	// operation itself works.
	Refused *RefusedInput `json:"refused,omitempty"`
}

// ObservationKey is where an instance's observations are kept: its release
// when known, so instances of one release share them, otherwise the
// instance's own ID (ontology rule 7).
func ObservationKey(id instance.ID, release instance.Release) string {
	if release.Version != "" {
		return release.String()
	}
	return string(id)
}

// Observations holds what this engine run has seen, by key (see
// ObservationKey). It is safe for concurrent use.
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
// operation replaces the earlier one, so At is the latest time it was seen,
// except that a 501 for the whole operation is never replaced by one that
// only refused an input: the operation stays unimplemented.
func (o *Observations) Record(key string, observation Observation) {
	o.mu.Lock()
	defer o.mu.Unlock()

	forKey, exists := o.byKey[key]
	if !exists {
		forKey = map[observed]Observation{}
		o.byKey[key] = forKey
	}
	identity := observed{service: observation.Service, operation: observation.Operation}
	if earlier, seen := forKey[identity]; seen && earlier.Refused == nil && observation.Refused != nil {
		earlier.At = observation.At
		forKey[identity] = earlier
		return
	}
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
