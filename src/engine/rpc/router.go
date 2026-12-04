package rpc

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
)

// Method describes one method a Router offers. The desktop app reads this list
// to decide what its renderer may call and what needs a confirmation.
type Method struct {
	Name string
	// MainOnly methods take a file path, so only the desktop app's main
	// process may call them, never its renderer.
	MainOnly bool
	// Destructive methods delete or overwrite something; the UI confirms with
	// the person first.
	Destructive bool
	// Params and Result are the Go types of the method's params and result.
	// Handle fills them in; they drive the generated TypeScript types.
	Params reflect.Type
	Result reflect.Type
}

// handlerFunc is a registered method after its params type is erased.
type handlerFunc func(ctx context.Context, params json.RawMessage) (any, error)

type route struct {
	method Method
	call   handlerFunc
}

// Router holds the methods a Conn serves. Register every method with Handle
// before serving; a Router is not safe to change while a Conn uses it.
type Router struct {
	routes map[string]route
	// names keeps registration order, so Methods lists methods predictably.
	names []string
}

// NewRouter returns a Router with no methods.
func NewRouter() *Router {
	return &Router{
		routes: map[string]route{},
	}
}

// builtinMethods are answered by every Conn itself.
var builtinMethods = []Method{
	{Name: "subscribe", Params: reflect.TypeFor[Topic](), Result: reflect.TypeFor[struct{}]()},
	{Name: "unsubscribe", Params: reflect.TypeFor[Topic](), Result: reflect.TypeFor[struct{}]()},
}

// Handle registers h as method m. P is the params type and R the result type;
// use struct{} for a method that takes or returns nothing.
//
// Params are decoded strictly: an unknown field is an Invalid error. Handle
// panics if the name is empty, reserved, or already registered, because that
// is a programming mistake found at startup.
func Handle[P, R any](r *Router, m Method, h func(ctx context.Context, params P) (R, error)) {
	if m.Name == "" {
		panic("rpc: method name is empty")
	}
	if isReserved(m.Name) {
		panic(fmt.Sprintf("rpc: method name %q is reserved", m.Name))
	}
	if _, exists := r.routes[m.Name]; exists {
		panic(fmt.Sprintf("rpc: method %q is registered twice", m.Name))
	}

	m.Params = reflect.TypeFor[P]()
	m.Result = reflect.TypeFor[R]()
	call := func(ctx context.Context, raw json.RawMessage) (any, error) {
		params, err := decodeParams[P](raw)
		if err != nil {
			return nil, err
		}
		return h(ctx, params)
	}

	r.routes[m.Name] = route{method: m, call: call}
	r.names = append(r.names, m.Name)
}

// Methods lists every method a Conn serving this Router answers: the built-in
// ones first, then the registered ones in registration order.
func (r *Router) Methods() []Method {
	methods := append([]Method{}, builtinMethods...)
	for _, name := range r.names {
		methods = append(methods, r.routes[name].method)
	}
	return methods
}

func (r *Router) lookup(name string) (route, bool) {
	found, ok := r.routes[name]
	return found, ok
}

// isReserved reports whether name belongs to the protocol itself.
func isReserved(name string) bool {
	if strings.HasPrefix(name, "$/") {
		return true
	}
	for _, builtin := range builtinMethods {
		if builtin.Name == name {
			return true
		}
	}
	return false
}

// decodeParams decodes raw into a P, refusing unknown fields and trailing
// data. Missing or null params decode to P's zero value.
func decodeParams[P any](raw json.RawMessage) (P, error) {
	var params P
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return params, nil
	}

	decoder := json.NewDecoder(bytes.NewReader(trimmed))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&params); err != nil {
		return params, NewError(Invalid, "params: %v", err)
	}
	if decoder.More() {
		return params, NewError(Invalid, "params: unexpected data after the JSON value")
	}
	return params, nil
}
