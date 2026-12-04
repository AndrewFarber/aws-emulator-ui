package awsemulator

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	awscloud "github.com/AndrewFarber/slipwork/src/engine/clouds/aws"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
)

// Product is AWS Emulator.
const Product instance.Product = "aws-emulator"

// healthTimeout bounds one health check in Status.
const healthTimeout = 2 * time.Second

// versionTimeout bounds reading the binary's version.
const versionTimeout = 5 * time.Second

// Driver starts, attaches to and discovers AWS Emulator instances.
type Driver struct {
	// bin is the aws-emulator binary; empty means find it on PATH.
	bin string
}

// NewDriver returns a Driver that runs bin, or aws-emulator from PATH when
// bin is empty.
func NewDriver(bin string) *Driver {
	return &Driver{bin: bin}
}

// Info describes AWS Emulator.
func (d *Driver) Info() instance.ProductInfo {
	return instance.ProductInfo{
		Product:   Product,
		Cloud:     awscloud.Cloud,
		Name:      "AWS Emulator",
		CanManage: d.binary("") != "",
	}
}

// binary picks the binary to run: the spec's, then the driver's, then PATH.
func (d *Driver) binary(specBin string) string {
	if specBin != "" {
		return specBin
	}
	if d.bin != "" {
		return d.bin
	}
	return FindBinary()
}

// Start runs a managed AWS Emulator on the spec's port. It returns once the
// process runs; Status reports when it answers its health check.
func (d *Driver) Start(ctx context.Context, s instance.Spec) (instance.Instance, error) {
	bin := d.binary(s.Bin)
	if bin == "" {
		return nil, instance.ErrNoBinary
	}
	dir, err := RunDir(s.Port)
	if err != nil {
		return nil, err
	}

	source := NewSource(dir, s.Port)
	process := NewProcess(bin, s.Port, healthCheck(source))
	if err := process.Start(); err != nil {
		return nil, err
	}

	version := readVersion(ctx, bin)
	return newEmulatorInstance(s.Port, source, process, version)
}

// Attach returns an external AWS Emulator instance on the spec's port, read
// from its run folder. Its version is unknown: the run folder doesn't record it.
func (d *Driver) Attach(_ context.Context, s instance.Spec) (instance.Instance, error) {
	dir, err := RunDir(s.Port)
	if err != nil {
		return nil, err
	}
	return newEmulatorInstance(s.Port, NewSource(dir, s.Port), nil, "")
}

// Discover lists the ports whose run folder holds an emulator's config, in
// port order. Each emulator writes its run folder when it starts and empties
// it when it stops.
func (d *Driver) Discover(_ context.Context) ([]instance.Spec, error) {
	root, err := runRoot()
	if err != nil {
		return nil, err
	}
	entries, err := os.ReadDir(root)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", root, err)
	}

	var specs []instance.Spec
	for _, entry := range entries {
		port, err := strconv.Atoi(entry.Name())
		if err != nil || !entry.IsDir() {
			continue
		}
		config := filepath.Join(root, entry.Name(), "config")
		if _, err := os.Stat(config); err != nil {
			continue
		}
		specs = append(specs, instance.Spec{Port: port})
	}
	slices.SortFunc(specs, func(a, b instance.Spec) int {
		return a.Port - b.Port
	})
	return specs, nil
}

// healthCheck returns a check that passes when the emulator in the run folder
// answers its health route.
func healthCheck(source *Source) func(context.Context) error {
	return func(ctx context.Context) error {
		conn, err := source.Conn(ctx)
		if err != nil {
			return err
		}
		return conn.Healthy(ctx)
	}
}

// readVersion asks the binary for its version, or returns "" if it can't
// tell. Telemetry stays off for this run too (ontology rule 12).
func readVersion(ctx context.Context, bin string) string {
	ctx, cancel := context.WithTimeout(ctx, versionTimeout)
	defer cancel()

	cmd := exec.CommandContext(ctx, bin, "--version")
	cmd.Env = append(os.Environ(), "EMULATOR_TELEMETRY=off")
	output, err := cmd.Output()
	if err != nil {
		return ""
	}
	return parseVersion(string(output))
}

// parseVersion finds the "Version: 1.0.1036" line in `aws-emulator --version`.
func parseVersion(output string) string {
	for line := range strings.Lines(output) {
		version, found := strings.CutPrefix(strings.TrimSpace(line), "Version:")
		if found {
			return strings.TrimSpace(version)
		}
	}
	return ""
}

// emulatorInstance is one AWS Emulator instance, managed or external.
type emulatorInstance struct {
	id     instance.ID
	port   int
	source *Source
	// process runs a managed instance; nil for an external one.
	process *Process
	// version is the release's version; empty when unknown.
	version string
}

func newEmulatorInstance(port int, source *Source, process *Process, version string) (*emulatorInstance, error) {
	id, err := instance.NewID(Product, port)
	if err != nil {
		return nil, err
	}
	return &emulatorInstance{
		id:      id,
		port:    port,
		source:  source,
		process: process,
		version: version,
	}, nil
}

func (e *emulatorInstance) ID() instance.ID {
	return e.id
}

func (e *emulatorInstance) Ownership() instance.Ownership {
	if e.process == nil {
		return instance.External
	}
	return instance.Managed
}

// Release returns the release read from the binary, or the zero Release for
// an external instance, whose version the run folder doesn't record.
func (e *emulatorInstance) Release() instance.Release {
	if e.version == "" {
		return instance.Release{}
	}
	return instance.Release{Product: Product, Version: e.version}
}

// Status reports the instance's release, ownership and process, and checks
// its health.
func (e *emulatorInstance) Status(ctx context.Context) instance.Status {
	status := instance.Status{
		ID:           e.id,
		Product:      Product,
		Release:      e.Release(),
		ReleaseBasis: instance.Unknown,
		Port:         e.port,
		Ownership:    e.Ownership(),
		RunDir:       e.source.Dir(),
	}
	if e.version != "" {
		status.ReleaseBasis = instance.Known
	}
	if e.process != nil {
		process := e.process.Status()
		status.Process = &process
	}

	ctx, cancel := context.WithTimeout(ctx, healthTimeout)
	defer cancel()

	conn, err := e.source.Conn(ctx)
	if err != nil {
		status.Error = err.Error()
		return status
	}
	status.Endpoint = conn.Endpoint
	status.Details = map[string]string{"region": conn.Region}

	if err := conn.Healthy(ctx); err != nil {
		status.Error = err.Error()
		return status
	}
	status.Healthy = true
	return status
}

// Stop stops a managed instance. An external instance is never stopped.
func (e *emulatorInstance) Stop(ctx context.Context) error {
	if e.process == nil {
		return fmt.Errorf("%s: %w", e.id, instance.ErrExternal)
	}
	return e.process.Stop(ctx)
}

// Conn returns an AWS connection to the instance's current run.
func (e *emulatorInstance) Conn(ctx context.Context) (instance.Conn, error) {
	conn, err := e.source.Conn(ctx)
	if err != nil {
		return nil, err
	}
	return awscloud.Conn{Config: conn.AWS}, nil
}

// Logs returns a managed instance's output, or nil for an external one.
func (e *emulatorInstance) Logs() *instance.LogBuffer {
	if e.process == nil {
		return nil
	}
	return e.process.Logs()
}
