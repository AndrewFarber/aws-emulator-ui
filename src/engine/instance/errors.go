package instance

import "errors"

// Errors from the registry and from drivers. The engine maps them to the
// ontology's error kinds; wrap them with context, never replace them.
var (
	// ErrUnknownProduct: no driver is registered for the product.
	ErrUnknownProduct = errors.New("unknown product")
	// ErrUnknownInstance: no instance has the ID.
	ErrUnknownInstance = errors.New("unknown instance")
	// ErrNoBinary: the product's binary isn't installed, so no instance of it
	// can be started here.
	ErrNoBinary = errors.New("product binary not found on PATH")
	// ErrPortInUse: another instance, or another program, holds the port.
	ErrPortInUse = errors.New("port already in use")
	// ErrAlreadyRunning: the managed instance is already starting or running.
	ErrAlreadyRunning = errors.New("instance already running")
	// ErrNotRunning: the managed instance has no process to stop.
	ErrNotRunning = errors.New("instance not running")
	// ErrExternal: the instance was started elsewhere, so it is never stopped
	// or restarted here.
	ErrExternal = errors.New("instance is external")
	// ErrManaged: the instance was started here, so it can't be forgotten
	// while its process runs; stop it first.
	ErrManaged = errors.New("instance is managed")
)
