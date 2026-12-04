// Package invoke is the generic call: any operation on any instance, named
// by service and operation, with JSON input and output.
//
// It is cloud-neutral (ontology rule 13). Each cloud brings an Invoker that
// speaks its API; the Caller routes a call to the right one.
package invoke

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/model"
)

// Call is one operation sent to one instance.
type Call struct {
	Instance  instance.ID     `json:"instance"`
	Service   model.ServiceID `json:"service"`
	Operation string          `json:"operation"`
	// Input is the operation's input as JSON, keyed by member name, such as
	// {"Bucket": "demo"}. Empty means no input.
	Input json.RawMessage `json:"input,omitempty"`
}

// Result is a call's output.
type Result struct {
	// Output is the operation's output as JSON, keyed by member name.
	Output json.RawMessage `json:"output"`
	// RequestID is the instance's ID for the request, when it sends one.
	RequestID string `json:"requestId,omitempty"`
	// DurationMS is how long the instance took to answer, in milliseconds.
	DurationMS int64 `json:"durationMs"`
}

// Invoker sends calls to instances of one cloud.
type Invoker interface {
	Cloud() model.Cloud
	// Services lists the services this invoker can call.
	Services() []model.ServiceID
	// Invoke sends the call over conn, which is a connection of the
	// invoker's cloud.
	Invoke(ctx context.Context, conn instance.Conn, c Call) (Result, error)
}

// Errors from invokers. An error the instance itself returned is an
// *InstanceError instead.
var (
	// ErrUnknownService: the invoker can't call the service.
	ErrUnknownService = errors.New("unknown service")
	// ErrUnknownOperation: the service has no such operation.
	ErrUnknownOperation = errors.New("unknown operation")
	// ErrInvalidInput: the input doesn't decode into the operation's input.
	ErrInvalidInput = errors.New("invalid input")
	// ErrStreaming: the operation streams a body, which a JSON call can't
	// carry. Use a file transfer instead, such as S3 upload and download.
	ErrStreaming = errors.New("operation streams its body")
	// ErrNoInvoker: no invoker speaks the instance's cloud.
	ErrNoInvoker = errors.New("no invoker for the cloud")
)

// InstanceError is an error the instance returned for a call.
type InstanceError struct {
	// Status is the HTTP status code, such as 404 or 501.
	Status int
	// Code is the instance's error code, such as "NoSuchBucket".
	Code      string
	Message   string
	RequestID string
	// Refused is the input a 501 named, when it named one: the operation
	// works, but not with this header or parameter.
	Refused *catalog.RefusedInput
}

func (e *InstanceError) Error() string {
	return fmt.Sprintf("instance returned %d %s: %s", e.Status, e.Code, e.Message)
}

// Unsupported reports whether the instance doesn't implement the operation:
// it answered 501 NotImplemented.
func (e *InstanceError) Unsupported() bool {
	return e.Status == statusNotImplemented
}

// statusNotImplemented is HTTP 501.
const statusNotImplemented = 501
