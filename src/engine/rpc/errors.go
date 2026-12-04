package rpc

import (
	"errors"
	"fmt"
)

// ErrorKind is the closed set of failure kinds in docs/ontology.md.
type ErrorKind string

// Error kinds. Adding one is a change to docs/ontology.md first.
const (
	// Conflict: the request clashes with current state (a busy port, an
	// instance that is already running, stopping an external instance).
	Conflict ErrorKind = "conflict"
	// Unavailable: something the request needs isn't installed.
	Unavailable ErrorKind = "unavailable"
	// Unsupported: the instance answered 501 NotImplemented.
	Unsupported ErrorKind = "unsupported"
	// NotFound: an unknown instance, service or operation, or a missing resource.
	NotFound ErrorKind = "notFound"
	// Invalid: bad params, unknown fields, or input that doesn't decode.
	Invalid ErrorKind = "invalid"
	// Instance: any other error the instance returned.
	Instance ErrorKind = "instance"
)

// Error is a failure a handler returns to the client. Any other error a
// handler returns reaches the client as an internal error.
type Error struct {
	Kind ErrorKind
	// Code is the instance's own error code, such as "NoSuchBucket".
	// Empty when the failure didn't come from an instance.
	Code    string
	Message string
}

func (e *Error) Error() string {
	return fmt.Sprintf("%s: %s", e.Kind, e.Message)
}

// NewError returns an Error of the given kind with a formatted message.
func NewError(kind ErrorKind, format string, args ...any) *Error {
	return &Error{
		Kind:    kind,
		Message: fmt.Sprintf(format, args...),
	}
}

// toErrorObject turns a handler's error into JSON-RPC's error member.
func toErrorObject(err error) *errorObject {
	var rpcErr *Error
	if !errors.As(err, &rpcErr) {
		return &errorObject{
			Code:    codeInternalError,
			Message: err.Error(),
		}
	}

	code := codeServerError
	if rpcErr.Kind == Invalid {
		code = codeInvalidParams
	}
	return &errorObject{
		Code:    code,
		Message: rpcErr.Message,
		Data: &errorData{
			Kind: rpcErr.Kind,
			Code: rpcErr.Code,
		},
	}
}
