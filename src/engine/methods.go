package engine

import (
	"context"
	"log"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/invoke"
	"github.com/AndrewFarber/slipwork/src/engine/model"
	"github.com/AndrewFarber/slipwork/src/engine/rpc"
)

// HelloParams are engine.hello's params.
type HelloParams struct {
	// Protocol is the protocol version the client speaks.
	Protocol int `json:"protocol"`
	// Client names the client, such as "slipwork-desktop 0.1.0", for logs.
	Client string `json:"client"`
}

// HelloResult tells the client what this engine offers.
type HelloResult struct {
	Protocol int                    `json:"protocol"`
	Version  string                 `json:"version"`
	Methods  []MethodInfo           `json:"methods"`
	Products []instance.ProductInfo `json:"products"`
}

// MethodInfo describes one method, so the app knows what its renderer may
// call and what needs a confirmation.
type MethodInfo struct {
	Name        string `json:"name"`
	MainOnly    bool   `json:"mainOnly"`
	Destructive bool   `json:"destructive"`
}

// InstanceParams name one instance.
type InstanceParams struct {
	Instance string `json:"instance"`
}

// PlaceParams say which product to run, or find, on which port.
type PlaceParams struct {
	Product string `json:"product"`
	Port    int    `json:"port"`
}

// LogsParams ask for a managed instance's log lines after a sequence number.
type LogsParams struct {
	Instance string `json:"instance"`
	// After is the last sequence number the client has; -1 for every line.
	After int64 `json:"after"`
}

// LogsResult are the kept log lines after LogsParams.After.
type LogsResult struct {
	// Epoch identifies the log buffer; a new epoch means the instance
	// restarted, so the client drops the lines it shows.
	Epoch string             `json:"epoch"`
	Lines []instance.LogLine `json:"lines"`
}

// ServiceParams name one service of an instance's release.
type ServiceParams struct {
	Instance string          `json:"instance"`
	Service  model.ServiceID `json:"service"`
}

// SchemasParams ask for schemas of one service of an instance's release.
type SchemasParams struct {
	Instance string          `json:"instance"`
	Service  model.ServiceID `json:"service"`
	// IDs are the schemas wanted; the answer adds every schema they reach.
	IDs []model.SchemaID `json:"ids"`
}

// Register adds the engine's methods to router. Register a cloud's own
// methods, such as S3 file transfers, separately.
func (e *Engine) Register(router *rpc.Router) {
	rpc.Handle(router, rpc.Method{Name: "engine.hello"}, func(_ context.Context, p HelloParams) (HelloResult, error) {
		return e.hello(router, p)
	})
	rpc.Handle(router, rpc.Method{Name: "instances.list"}, e.listInstances)
	rpc.Handle(router, rpc.Method{Name: "instances.start"}, e.startInstance)
	rpc.Handle(router, rpc.Method{Name: "instances.attach"}, e.attachInstance)
	rpc.Handle(router, rpc.Method{Name: "instances.stop", Destructive: true}, e.stopInstance)
	rpc.Handle(router, rpc.Method{Name: "instances.forget"}, e.forgetInstance)
	rpc.Handle(router, rpc.Method{Name: "instances.logs"}, e.instanceLogs)
	// The app judges each call's operation: Delete*, Remove*, Terminate*
	// and Purge* need a confirmation. One method can't say so for all.
	rpc.Handle(router, rpc.Method{Name: "call"}, e.call)
	rpc.Handle(router, rpc.Method{Name: "services.list"}, e.listServices)
	rpc.Handle(router, rpc.Method{Name: "services.describe"}, e.describeService)
	rpc.Handle(router, rpc.Method{Name: "schemas.get"}, e.getSchemas)
	rpc.Handle(router, rpc.Method{Name: "resourceTypes.list"}, e.listResourceTypes)
}

func (e *Engine) hello(router *rpc.Router, p HelloParams) (HelloResult, error) {
	if p.Protocol != ProtocolVersion {
		return HelloResult{}, rpc.NewError(rpc.Invalid,
			"this engine speaks protocol %d; the client speaks %d", ProtocolVersion, p.Protocol)
	}
	log.Printf("engine: hello from %q", p.Client)

	var methods []MethodInfo
	for _, m := range router.Methods() {
		methods = append(methods, MethodInfo{Name: m.Name, MainOnly: m.MainOnly, Destructive: m.Destructive})
	}
	return HelloResult{
		Protocol: ProtocolVersion,
		Version:  e.version,
		Methods:  methods,
		Products: e.registry.Products(),
	}, nil
}

// listInstances returns every instance, after attaching any newly running
// external ones. A failed discovery is logged; the list still returns.
func (e *Engine) listInstances(ctx context.Context, _ struct{}) ([]instance.Status, error) {
	if err := e.registry.Discover(ctx); err != nil {
		log.Printf("engine: discover instances: %v", err)
	}
	statuses := e.registry.List(ctx)
	for i, status := range statuses {
		statuses[i] = e.catalogs.Resolve(status)
	}
	return statuses, nil
}

func (e *Engine) startInstance(ctx context.Context, p PlaceParams) (instance.Status, error) {
	started, err := e.registry.Start(ctx, instance.Product(p.Product), instance.Spec{Port: p.Port})
	if err != nil {
		return instance.Status{}, ToRPCError(err)
	}
	e.forwardLogs(started)
	return e.status(ctx, started), nil
}

func (e *Engine) attachInstance(ctx context.Context, p PlaceParams) (instance.Status, error) {
	attached, err := e.registry.Attach(ctx, instance.Product(p.Product), instance.Spec{Port: p.Port})
	if err != nil {
		return instance.Status{}, ToRPCError(err)
	}
	return e.status(ctx, attached), nil
}

func (e *Engine) stopInstance(ctx context.Context, p InstanceParams) (instance.Status, error) {
	found, err := e.findInstance(p.Instance)
	if err != nil {
		return instance.Status{}, err
	}
	if err := found.Stop(ctx); err != nil {
		return instance.Status{}, ToRPCError(err)
	}
	return e.status(ctx, found), nil
}

func (e *Engine) forgetInstance(ctx context.Context, p InstanceParams) (struct{}, error) {
	id, err := parseInstanceID(p.Instance)
	if err != nil {
		return struct{}{}, err
	}
	return struct{}{}, ToRPCError(e.registry.Forget(ctx, id))
}

func (e *Engine) instanceLogs(_ context.Context, p LogsParams) (LogsResult, error) {
	found, err := e.findInstance(p.Instance)
	if err != nil {
		return LogsResult{}, err
	}
	logs := found.Logs()
	if logs == nil {
		return LogsResult{}, rpc.NewError(rpc.Conflict,
			"%s is external: its logs go wherever it was started", found.ID())
	}
	lines, _ := logs.Since(p.After)
	return LogsResult{Epoch: logs.Epoch(), Lines: lines}, nil
}

func (e *Engine) call(ctx context.Context, c invoke.Call) (invoke.Result, error) {
	if _, err := parseInstanceID(string(c.Instance)); err != nil {
		return invoke.Result{}, err
	}
	result, err := e.caller.Call(ctx, c)
	return result, ToRPCError(err)
}

// listServices counts each service's operations by level, for the
// instance's release, with the instance's observations applied.
func (e *Engine) listServices(ctx context.Context, p InstanceParams) (catalog.Services, error) {
	found, err := e.findInstance(p.Instance)
	if err != nil {
		return catalog.Services{}, err
	}
	return e.catalogs.ListServices(e.status(ctx, found), e.observationsOf(found)), nil
}

// describeService returns every operation of a service, with its docs and
// coverage, for the instance's release.
func (e *Engine) describeService(ctx context.Context, p ServiceParams) (catalog.ServiceDescription, error) {
	found, err := e.findInstance(p.Instance)
	if err != nil {
		return catalog.ServiceDescription{}, err
	}
	description, err := e.catalogs.DescribeService(e.status(ctx, found), p.Service, e.observationsOf(found))
	return description, ToRPCError(err)
}

// listResourceTypes returns the coverage of every resource type the
// instance's release's catalog lists (rule 14).
func (e *Engine) listResourceTypes(ctx context.Context, p InstanceParams) (catalog.ResourceTypes, error) {
	found, err := e.findInstance(p.Instance)
	if err != nil {
		return catalog.ResourceTypes{}, err
	}
	return e.catalogs.ListResourceTypes(e.status(ctx, found)), nil
}

// getSchemas returns schemas from the instance's release's own model.
func (e *Engine) getSchemas(ctx context.Context, p SchemasParams) ([]model.Schema, error) {
	found, err := e.findInstance(p.Instance)
	if err != nil {
		return nil, err
	}
	if len(p.IDs) == 0 {
		return nil, rpc.NewError(rpc.Invalid, "params: ids is empty")
	}
	schemas, err := e.catalogs.Schemas(e.status(ctx, found).Release, p.Service, p.IDs)
	return schemas, ToRPCError(err)
}

// status checks an instance and resolves its release (rule 6).
func (e *Engine) status(ctx context.Context, found instance.Instance) instance.Status {
	return e.catalogs.Resolve(found.Status(ctx))
}

// observationsOf returns what calls have seen of an instance (rule 7).
func (e *Engine) observationsOf(found instance.Instance) []catalog.Observation {
	return e.observations.List(catalog.ObservationKey(found.ID(), found.Release()))
}

// findInstance parses an instance ID from params and looks it up.
func (e *Engine) findInstance(raw string) (instance.Instance, error) {
	id, err := parseInstanceID(raw)
	if err != nil {
		return nil, err
	}
	found, err := e.registry.Get(id)
	if err != nil {
		return nil, ToRPCError(err)
	}
	return found, nil
}

// parseInstanceID reads an instance ID from params; a malformed one is an
// Invalid error.
func parseInstanceID(raw string) (instance.ID, error) {
	id, err := instance.ParseID(raw)
	if err != nil {
		return "", rpc.NewError(rpc.Invalid, "params: %v", err)
	}
	return id, nil
}

// FindInstance looks up an instance for a cloud's own methods, such as S3
// file transfers, with the same errors as the engine's methods.
func (e *Engine) FindInstance(raw string) (instance.Instance, error) {
	return e.findInstance(raw)
}
