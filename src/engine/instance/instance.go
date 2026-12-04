package instance

import (
	"context"

	"github.com/AndrewFarber/slipwork/src/engine/model"
)

// Ownership says whether this engine started an instance: the closed set in
// docs/ontology.md.
type Ownership string

const (
	// Managed means started by this process. It is stopped when the process
	// exits, and its logs are captured.
	Managed Ownership = "managed"
	// External means started some other way. It is never stopped here.
	External Ownership = "external"
)

// ReleaseBasis says how an instance's release is known: the "Release basis"
// closed set in docs/ontology.md (rule 6).
type ReleaseBasis string

const (
	// Known means read from the instance or its binary.
	Known ReleaseBasis = "known"
	// Assumed means the latest release of the product that has a catalog. Set
	// by the catalog (Phase 2), never by a driver.
	Assumed ReleaseBasis = "assumed"
	// Unknown means not readable, and no catalog to assume one from.
	Unknown ReleaseBasis = "unknown"
)

// ProductInfo is what a driver declares about its product.
type ProductInfo struct {
	Product Product     `json:"product"`
	Cloud   model.Cloud `json:"cloud"`
	// Name is for people, such as "AWS Emulator".
	Name string `json:"name"`
	// CanManage reports whether the driver can run the product's binary on
	// this machine, so managed instances can be started.
	CanManage bool `json:"canManage"`
}

// Status is a snapshot of one instance.
type Status struct {
	ID           ID           `json:"id"`
	Product      Product      `json:"product"`
	Release      Release      `json:"release"`
	ReleaseBasis ReleaseBasis `json:"releaseBasis"`
	Port         int          `json:"port"`
	Ownership    Ownership    `json:"ownership"`
	// Process describes a managed instance's process; nil for an external one.
	Process *ProcessStatus `json:"process,omitempty"`
	// Healthy reports whether the instance answered its health check.
	Healthy bool `json:"healthy"`
	// Error says why the health check failed.
	Error string `json:"error,omitempty"`
	// Endpoint is the instance's base URL, when known.
	Endpoint string `json:"endpoint,omitempty"`
	// Details are cloud-specific facts for display, such as {"region": "us-east-1"}.
	Details map[string]string `json:"details,omitempty"`
	// RunDir is where the product keeps this instance's connection files.
	RunDir string `json:"runDir,omitempty"`
}

// Conn is how to reach an instance. Each cloud has its own implementation,
// which only that cloud's invoker type-asserts and uses.
type Conn interface {
	Cloud() model.Cloud
}

// Instance is one running or reachable copy of a product.
type Instance interface {
	ID() ID
	Ownership() Ownership
	// Release returns the instance's release when it is known, or the zero
	// Release. It never checks health, so it is cheap to call.
	Release() Release
	// Status checks the instance's health; ctx bounds the check.
	Status(ctx context.Context) Status
	// Stop stops a managed instance's process. It returns ErrExternal for an
	// external instance, and ErrNotRunning when there is no process to stop.
	Stop(ctx context.Context) error
	// Conn returns how to reach the instance now. Call it for each use: an
	// instance restarted on the same port has new keys.
	Conn(ctx context.Context) (Conn, error)
	// Logs returns a managed instance's output, or nil for an external one.
	Logs() *LogBuffer
}

// Spec says where an instance runs.
type Spec struct {
	Port int
	// Bin is the product's binary; empty means find it on PATH.
	Bin string
}

// Driver knows one product: how to start, attach to and discover its
// instances. Only drivers touch a product's binary, run folder or health
// route (ontology rule 1).
type Driver interface {
	Info() ProductInfo
	// Start runs a new managed instance. It returns ErrPortInUse if anything
	// already listens on the port, and ErrNoBinary if the binary is missing.
	Start(ctx context.Context, s Spec) (Instance, error)
	// Attach returns an external instance for an instance started elsewhere.
	// It need not be running yet; its Status says whether it answers.
	Attach(ctx context.Context, s Spec) (Instance, error)
	// Discover lists the instances of this product that appear to be
	// running on this machine.
	Discover(ctx context.Context) ([]Spec, error)
}
