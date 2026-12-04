package catalog

import (
	"fmt"
	"slices"

	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/model"
)

// Services is what an instance covers, service by service.
type Services struct {
	Release      instance.Release      `json:"release"`
	ReleaseBasis instance.ReleaseBasis `json:"releaseBasis"`
	// Services are ordered by ID; empty when there is no catalog.
	Services []ServiceSummary `json:"services"`
}

// ServiceSummary counts one service's operations by level.
type ServiceSummary struct {
	Service model.ServiceID `json:"service"`
	Name    string          `json:"name"`
	// Operations is how many operations the service's model has.
	Operations int `json:"operations"`
	// Counts holds the number of operations at each level; every level is
	// present, zero included.
	Counts map[Level]int `json:"counts"`
}

// ServiceDescription is one service as an instance covers it.
type ServiceDescription struct {
	Release      instance.Release      `json:"release"`
	ReleaseBasis instance.ReleaseBasis `json:"releaseBasis"`
	Service      model.ServiceID       `json:"service"`
	Name         string                `json:"name"`
	Cloud        model.Cloud           `json:"cloud"`
	Protocol     string                `json:"protocol"`
	APIVersion   string                `json:"apiVersion"`
	Docs         string                `json:"docs,omitempty"`
	// Operations are ordered by name.
	Operations []OperationDescription `json:"operations"`
}

// OperationDescription is one operation's model and coverage.
type OperationDescription struct {
	Name       string            `json:"name"`
	Coverage   Coverage          `json:"coverage"`
	Input      model.SchemaID    `json:"input,omitempty"`
	Output     model.SchemaID    `json:"output,omitempty"`
	Errors     []model.SchemaID  `json:"errors,omitempty"`
	Pagination *model.Pagination `json:"pagination,omitempty"`
	Docs       string            `json:"docs,omitempty"`
}

// ListServices counts each service's operations by level for an instance
// whose status Resolve has filled in, with its observations applied.
func (s *Store) ListServices(status instance.Status, observations []Observation) Services {
	result := Services{
		Release:      status.Release,
		ReleaseBasis: status.ReleaseBasis,
		Services:     []ServiceSummary{},
	}
	catalog, err := s.Catalog(status.Release)
	if err != nil {
		return result
	}
	for _, service := range catalog.Services {
		summary := ServiceSummary{
			Service:    service.Service,
			Name:       service.Name,
			Operations: len(service.Operations),
			Counts:     map[Level]int{},
		}
		for _, level := range Levels {
			summary.Counts[level] = 0
		}
		for _, coverage := range effective(service, observations) {
			summary.Counts[coverage.Level]++
		}
		result.Services = append(result.Services, summary)
	}
	return result
}

// DescribeService returns every operation of a service, with its docs and
// its coverage after observations, for an instance whose status Resolve
// has filled in.
func (s *Store) DescribeService(status instance.Status, id model.ServiceID, observations []Observation) (ServiceDescription, error) {
	catalog, err := s.Catalog(status.Release)
	if err != nil {
		return ServiceDescription{}, err
	}
	index := slices.IndexFunc(catalog.Services, func(c ServiceCoverage) bool { return c.Service == id })
	if index < 0 {
		return ServiceDescription{}, fmt.Errorf("%s in %s: %w", id, status.Release, ErrUnknownService)
	}
	service, err := s.Service(status.Release, id)
	if err != nil {
		return ServiceDescription{}, err
	}

	description := ServiceDescription{
		Release:      status.Release,
		ReleaseBasis: status.ReleaseBasis,
		Service:      service.ID,
		Name:         service.Name,
		Cloud:        service.Cloud,
		Protocol:     service.Protocol,
		APIVersion:   service.APIVersion,
		Docs:         service.Docs,
		Operations:   []OperationDescription{},
	}
	for _, coverage := range effective(catalog.Services[index], observations) {
		operation, found := service.Operation(coverage.Operation)
		if !found {
			return ServiceDescription{}, fmt.Errorf("%s %s in %s: covered but not modeled", id, coverage.Operation, status.Release)
		}
		description.Operations = append(description.Operations, OperationDescription{
			Name:       coverage.Operation,
			Coverage:   coverage,
			Input:      operation.Input,
			Output:     operation.Output,
			Errors:     operation.Errors,
			Pagination: operation.Pagination,
			Docs:       operation.Docs,
		})
	}
	return description, nil
}

// Schemas returns the named schemas of a service in the release, followed
// by every schema they reach, each once, so a client can build a form from
// one answer.
func (s *Store) Schemas(release instance.Release, id model.ServiceID, ids []model.SchemaID) ([]model.Schema, error) {
	service, err := s.Service(release, id)
	if err != nil {
		return nil, err
	}

	var schemas []model.Schema
	seen := map[model.SchemaID]bool{}
	queue := slices.Clone(ids)
	for len(queue) > 0 {
		next := queue[0]
		queue = queue[1:]
		if next == "" || seen[next] {
			continue
		}
		seen[next] = true

		schema, found := service.Schemas[next]
		if !found {
			return nil, fmt.Errorf("%s in %s %s: %w", next, release, id, ErrUnknownSchema)
		}
		schemas = append(schemas, schema)
		queue = append(queue, schema.Element, schema.Key)
		for _, member := range schema.Members {
			queue = append(queue, member.Schema)
		}
	}
	return schemas, nil
}

// effective returns a service's coverage with the service's observations
// applied (rule 8).
func effective(service ServiceCoverage, observations []Observation) []Coverage {
	operations := slices.Clone(service.Operations)
	for _, observation := range observations {
		if observation.Service != service.Service {
			continue
		}
		index := slices.IndexFunc(operations, func(c Coverage) bool { return c.Operation == observation.Operation })
		if index >= 0 {
			operations[index] = Apply(operations[index], observation)
		}
	}
	return operations
}
