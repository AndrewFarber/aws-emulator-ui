package engine

import (
	"errors"
	"net/http"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/invoke"
	"github.com/AndrewFarber/slipwork/src/engine/rpc"
)

// errorKinds maps each sentinel error to the ontology's error kind.
var errorKinds = []struct {
	err  error
	kind rpc.ErrorKind
}{
	{instance.ErrUnknownProduct, rpc.NotFound},
	{instance.ErrUnknownInstance, rpc.NotFound},
	{invoke.ErrUnknownService, rpc.NotFound},
	{invoke.ErrUnknownOperation, rpc.NotFound},
	{catalog.ErrUnknownService, rpc.NotFound},
	{catalog.ErrUnknownOperation, rpc.NotFound},
	{catalog.ErrUnknownSchema, rpc.NotFound},
	{catalog.ErrNoCatalog, rpc.Unavailable},
	{instance.ErrPortInUse, rpc.Conflict},
	{instance.ErrAlreadyRunning, rpc.Conflict},
	{instance.ErrNotRunning, rpc.Conflict},
	{instance.ErrExternal, rpc.Conflict},
	{instance.ErrManaged, rpc.Conflict},
	{instance.ErrNoBinary, rpc.Unavailable},
	{invoke.ErrNoInvoker, rpc.Unavailable},
	{invoke.ErrInvalidInput, rpc.Invalid},
	{invoke.ErrStreaming, rpc.Invalid},
}

// ToRPCError turns an error from the registry, a driver or an invoker into
// an *rpc.Error with the ontology's error kind. An error it doesn't know
// passes through, and reaches the client as an internal error.
func ToRPCError(err error) error {
	if err == nil {
		return nil
	}
	var rpcErr *rpc.Error
	if errors.As(err, &rpcErr) {
		return err
	}

	var instanceErr *invoke.InstanceError
	if errors.As(err, &instanceErr) {
		return &rpc.Error{
			Kind:    instanceErrorKind(instanceErr),
			Code:    instanceErr.Code,
			Message: instanceErr.Message,
		}
	}

	for _, known := range errorKinds {
		if errors.Is(err, known.err) {
			return &rpc.Error{Kind: known.kind, Message: err.Error()}
		}
	}
	return err
}

// instanceErrorKind picks the kind for an error the instance returned.
func instanceErrorKind(err *invoke.InstanceError) rpc.ErrorKind {
	switch {
	case err.Unsupported():
		return rpc.Unsupported
	case err.Status == http.StatusNotFound:
		return rpc.NotFound
	default:
		return rpc.Instance
	}
}
