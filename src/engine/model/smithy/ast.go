// Package smithy reads a Smithy 2.0 JSON model, the format AWS publishes its
// service models in, into the cloud-neutral model package.
//
// It is the only place that knows Smithy's shapes and traits (ontology rule
// 13). It reads only the documents it is given: a release's own model and its
// local additions, never an outside model (rule 9).
package smithy

import (
	"bytes"
	"encoding/json"
	"fmt"
	"slices"
)

// document is a Smithy JSON AST file.
type document struct {
	Smithy string            `json:"smithy"`
	Shapes map[string]*shape `json:"shapes"`
}

// shape is one Smithy shape: a service, an operation, or a type.
type shape struct {
	Type    string         `json:"type"`
	Members orderedMembers `json:"members"`
	Member  *memberRef     `json:"member"`
	Key     *memberRef     `json:"key"`
	Value   *memberRef     `json:"value"`
	Input   *reference     `json:"input"`
	Output  *reference     `json:"output"`
	Errors  []reference    `json:"errors"`
	Traits  traits         `json:"traits"`
	Version string         `json:"version"`
	Ops     []reference    `json:"operations"`
	Res     []reference    `json:"resources"`
	// A resource binds operations through its lifecycle too.
	Create        *reference  `json:"create"`
	Put           *reference  `json:"put"`
	Read          *reference  `json:"read"`
	Update        *reference  `json:"update"`
	Delete        *reference  `json:"delete"`
	List          *reference  `json:"list"`
	CollectionOps []reference `json:"collectionOperations"`
}

// boundOperations lists the operations a service or resource binds itself:
// its operations, a resource's lifecycle operations and its collection
// operations. Operations bound through its resources aren't included.
func (s shape) boundOperations() []reference {
	bound := slices.Concat(s.Ops, s.CollectionOps)
	for _, lifecycle := range []*reference{s.Create, s.Put, s.Read, s.Update, s.Delete, s.List} {
		if lifecycle != nil {
			bound = append(bound, *lifecycle)
		}
	}
	return bound
}

// reference points at another shape.
type reference struct {
	Target string `json:"target"`
}

// memberRef is a member: a target plus its own traits.
type memberRef struct {
	Target string `json:"target"`
	Traits traits `json:"traits"`
}

// namedMember is one member of a structure, union or enum.
type namedMember struct {
	Name string
	memberRef
}

// orderedMembers keeps members in the order the model lists them, which a
// Go map would lose: forms show members in this order.
type orderedMembers []namedMember

// UnmarshalJSON reads a JSON object of members, keeping their order.
func (m *orderedMembers) UnmarshalJSON(data []byte) error {
	decoder := json.NewDecoder(bytes.NewReader(data))
	opening, err := decoder.Token()
	if err != nil {
		return err
	}
	if opening != json.Delim('{') {
		return fmt.Errorf("members: want an object, got %v", opening)
	}
	for decoder.More() {
		token, err := decoder.Token()
		if err != nil {
			return err
		}
		name, ok := token.(string)
		if !ok {
			return fmt.Errorf("members: want a name, got %v", token)
		}
		var member memberRef
		if err := decoder.Decode(&member); err != nil {
			return fmt.Errorf("member %s: %w", name, err)
		}
		*m = append(*m, namedMember{Name: name, memberRef: member})
	}
	_, err = decoder.Token()
	return err
}

// traits are a shape's or member's traits, by trait shape ID.
type traits map[string]json.RawMessage

// has reports whether the trait is present.
func (t traits) has(id string) bool {
	_, found := t[id]
	return found
}

// text returns a trait whose value is a string, such as documentation.
func (t traits) text(id string) string {
	raw, found := t[id]
	if !found {
		return ""
	}
	var value string
	if err := json.Unmarshal(raw, &value); err != nil {
		return ""
	}
	return value
}

// decode reads a trait's value into v; it reports whether the trait is there.
func (t traits) decode(id string, v any) (bool, error) {
	raw, found := t[id]
	if !found {
		return false, nil
	}
	if err := json.Unmarshal(raw, v); err != nil {
		return true, fmt.Errorf("trait %s: %w", id, err)
	}
	return true, nil
}
