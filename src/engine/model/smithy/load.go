package smithy

import (
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/AndrewFarber/slipwork/src/engine/model"
)

// Trait and prelude shape IDs the loader reads.
const (
	traitDocumentation = "smithy.api#documentation"
	traitRequired      = "smithy.api#required"
	traitHTTPHeader    = "smithy.api#httpHeader"
	traitPrefixHeaders = "smithy.api#httpPrefixHeaders"
	traitHTTPQuery     = "smithy.api#httpQuery"
	traitQueryParams   = "smithy.api#httpQueryParams"
	traitHTTPLabel     = "smithy.api#httpLabel"
	traitHTTPPayload   = "smithy.api#httpPayload"
	traitEnum          = "smithy.api#enum"
	traitEnumValue     = "smithy.api#enumValue"
	traitLength        = "smithy.api#length"
	traitRange         = "smithy.api#range"
	traitPattern       = "smithy.api#pattern"
	traitStreaming     = "smithy.api#streaming"
	traitPaginated     = "smithy.api#paginated"
	traitTitle         = "smithy.api#title"
	traitAWSService    = "aws.api#service"
	protocolNamespace  = "aws.protocols#"
	unitShape          = "smithy.api#Unit"
	preludeNamespace   = "smithy.api#"
)

// ErrNoService means the documents hold no service shape, or more than one.
var ErrNoService = errors.New("want exactly one service shape")

// Load reads one service from Smithy JSON documents: the model first, then
// any local additions, whose shapes replace the model's (see mergeShapes).
// cloud is the cloud the service belongs to.
func Load(cloud model.Cloud, documents ...[]byte) (model.Service, error) {
	shapes := map[string]*shape{}
	for i, raw := range documents {
		var doc document
		if err := json.Unmarshal(raw, &doc); err != nil {
			return model.Service{}, fmt.Errorf("document %d: %w", i, err)
		}
		if !strings.HasPrefix(doc.Smithy, "2.") {
			return model.Service{}, fmt.Errorf("document %d: Smithy %q, want 2.x", i, doc.Smithy)
		}
		mergeShapes(shapes, doc.Shapes)
	}

	serviceID, err := findService(shapes)
	if err != nil {
		return model.Service{}, err
	}
	l := loader{shapes: shapes, schemas: map[model.SchemaID]model.Schema{}}
	return l.service(cloud, serviceID)
}

// mergeShapes adds a document's shapes, replacing shapes already there. A
// structure with no members doesn't replace a modeled one: local additions
// declare such a stub only to say what a member's target is.
func mergeShapes(shapes, added map[string]*shape) {
	for id, addedShape := range added {
		existing, found := shapes[id]
		isStub := addedShape.Type == "structure" && len(addedShape.Members) == 0
		if found && isStub && existing.Type == "structure" {
			continue
		}
		shapes[id] = addedShape
	}
}

func findService(shapes map[string]*shape) (string, error) {
	var services []string
	for id, s := range shapes {
		if s.Type == "service" {
			services = append(services, id)
		}
	}
	if len(services) != 1 {
		return "", fmt.Errorf("%w: found %d", ErrNoService, len(services))
	}
	return services[0], nil
}

// loader converts shapes into the model, collecting every schema reached.
type loader struct {
	shapes  map[string]*shape
	schemas map[model.SchemaID]model.Schema
}

func (l *loader) service(cloud model.Cloud, id string) (model.Service, error) {
	serviceShape := l.shapes[id]

	var awsService struct {
		SDKID string `json:"sdkId"`
	}
	if _, err := serviceShape.Traits.decode(traitAWSService, &awsService); err != nil {
		return model.Service{}, err
	}
	name := awsService.SDKID
	if name == "" {
		name = shapeName(id)
	}

	defaults := model.Pagination{}
	if _, err := serviceShape.Traits.decode(traitPaginated, &defaults); err != nil {
		return model.Service{}, err
	}

	service := model.Service{
		ID:         model.ServiceID(strings.ToLower(strings.ReplaceAll(name, " ", ""))),
		Cloud:      cloud,
		Name:       cmp.Or(serviceShape.Traits.text(traitTitle), name),
		Protocol:   protocol(serviceShape.Traits),
		APIVersion: serviceShape.Version,
		Docs:       plainText(serviceShape.Traits.text(traitDocumentation)),
		Schemas:    l.schemas,
	}

	operationIDs, err := l.operationIDs(id)
	if err != nil {
		return model.Service{}, err
	}
	for _, operationID := range operationIDs {
		operation, err := l.operation(operationID, defaults)
		if err != nil {
			return model.Service{}, fmt.Errorf("operation %s: %w", operationID, err)
		}
		service.Operations = append(service.Operations, operation)
	}
	slices.SortFunc(service.Operations, func(a, b model.Operation) int {
		return strings.Compare(a.Name, b.Name)
	})
	return service, nil
}

// protocol names the service's AWS protocol trait, such as "restXml".
func protocol(t traits) string {
	var names []string
	for id := range t {
		if name, found := strings.CutPrefix(id, protocolNamespace); found {
			names = append(names, name)
		}
	}
	slices.Sort(names)
	return strings.Join(names, ",")
}

// operationIDs lists the service's operations, including those bound
// through its resources.
func (l *loader) operationIDs(serviceID string) ([]string, error) {
	seen := map[string]bool{}
	var ids []string
	var visit func(id string) error
	visit = func(id string) error {
		s, found := l.shapes[id]
		if !found {
			return fmt.Errorf("shape %s: not in the model", id)
		}
		for _, operation := range s.boundOperations() {
			if !seen[operation.Target] {
				seen[operation.Target] = true
				ids = append(ids, operation.Target)
			}
		}
		for _, resource := range s.Res {
			if err := visit(resource.Target); err != nil {
				return err
			}
		}
		return nil
	}
	return ids, visit(serviceID)
}

func (l *loader) operation(id string, defaults model.Pagination) (model.Operation, error) {
	s, found := l.shapes[id]
	if !found || s.Type != "operation" {
		return model.Operation{}, errors.New("not an operation shape")
	}
	operation := model.Operation{
		Name: shapeName(id),
		Docs: plainText(s.Traits.text(traitDocumentation)),
	}

	var err error
	if operation.Input, err = l.optionalSchema(s.Input); err != nil {
		return model.Operation{}, err
	}
	if operation.Output, err = l.optionalSchema(s.Output); err != nil {
		return model.Operation{}, err
	}
	for _, failure := range s.Errors {
		errorID, err := l.schema(failure.Target)
		if err != nil {
			return model.Operation{}, err
		}
		operation.Errors = append(operation.Errors, errorID)
	}

	var pagination model.Pagination
	paginated, err := s.Traits.decode(traitPaginated, &pagination)
	if err != nil {
		return model.Operation{}, err
	}
	if paginated {
		pagination.InputToken = cmp.Or(pagination.InputToken, defaults.InputToken)
		pagination.OutputToken = cmp.Or(pagination.OutputToken, defaults.OutputToken)
		pagination.Items = cmp.Or(pagination.Items, defaults.Items)
		pagination.PageSize = cmp.Or(pagination.PageSize, defaults.PageSize)
		operation.Pagination = &pagination
	}
	return operation, nil
}

// optionalSchema converts an operation's input or output; Unit means none.
func (l *loader) optionalSchema(ref *reference) (model.SchemaID, error) {
	if ref == nil || ref.Target == unitShape {
		return "", nil
	}
	return l.schema(ref.Target)
}

// schema converts the shape with this ID, and every shape it reaches, once.
func (l *loader) schema(id string) (model.SchemaID, error) {
	schemaID := model.SchemaID(id)
	if _, done := l.schemas[schemaID]; done {
		return schemaID, nil
	}

	s, found := l.shapes[id]
	if !found {
		prelude, ok := preludeSchema(id)
		if !ok {
			return "", fmt.Errorf("shape %s: not in the model", id)
		}
		l.schemas[schemaID] = prelude
		return schemaID, nil
	}

	schema := model.Schema{
		ID:        schemaID,
		Docs:      plainText(s.Traits.text(traitDocumentation)),
		Streaming: s.Traits.has(traitStreaming),
	}
	// Record the schema before its members, so a recursive one terminates.
	l.schemas[schemaID] = schema

	var err error
	switch s.Type {
	case "structure", "union":
		schema.Type = model.SchemaType(s.Type)
		schema.Members, err = l.members(s.Members)
	case "list", "set":
		schema.Type = model.List
		schema.Element, err = l.target(s.Member)
	case "map":
		schema.Type = model.Map
		if schema.Key, err = l.target(s.Key); err == nil {
			schema.Element, err = l.target(s.Value)
		}
	case "enum", "intEnum":
		schema.Type = model.Enum
		schema.Enum = enumValues(s)
	case "string":
		schema.Type = model.String
		schema.Enum, err = legacyEnum(s.Traits)
		if len(schema.Enum) > 0 {
			schema.Type = model.Enum
		}
	default:
		simple, ok := simpleTypes[s.Type]
		if !ok {
			return "", fmt.Errorf("shape %s: type %q has no schema type", id, s.Type)
		}
		schema.Type = simple
	}
	if err != nil {
		return "", fmt.Errorf("shape %s: %w", id, err)
	}

	if schema.Constraints, err = constraints(s.Traits); err != nil {
		return "", fmt.Errorf("shape %s: %w", id, err)
	}
	l.schemas[schemaID] = schema
	return schemaID, nil
}

// simpleTypes maps Smithy's simple types to schema types.
var simpleTypes = map[string]model.SchemaType{
	"blob":       model.Blob,
	"boolean":    model.Boolean,
	"byte":       model.Integer,
	"short":      model.Integer,
	"integer":    model.Integer,
	"long":       model.Long,
	"bigInteger": model.Long,
	"float":      model.Double,
	"double":     model.Double,
	"bigDecimal": model.Double,
	"timestamp":  model.Timestamp,
	"document":   model.Document,
	"string":     model.String,
}

// preludeSchema returns a schema for a Smithy prelude shape, such as
// smithy.api#String, which models use without declaring.
func preludeSchema(id string) (model.Schema, bool) {
	name, found := strings.CutPrefix(id, preludeNamespace)
	if !found {
		return model.Schema{}, false
	}
	if name == "Unit" {
		return model.Schema{ID: model.SchemaID(id), Type: model.Structure}, true
	}
	name = strings.TrimPrefix(name, "Primitive")
	simple, ok := simpleTypes[strings.ToLower(name[:1])+name[1:]]
	if !ok {
		return model.Schema{}, false
	}
	return model.Schema{ID: model.SchemaID(id), Type: simple}, true
}

func (l *loader) target(ref *memberRef) (model.SchemaID, error) {
	if ref == nil {
		return "", errors.New("missing member")
	}
	return l.schema(ref.Target)
}

func (l *loader) members(members orderedMembers) ([]model.Member, error) {
	var converted []model.Member
	for _, m := range members {
		schemaID, err := l.schema(m.Target)
		if err != nil {
			return nil, fmt.Errorf("member %s: %w", m.Name, err)
		}
		location, wireName := memberLocation(m.Traits)
		converted = append(converted, model.Member{
			Name:     m.Name,
			Schema:   schemaID,
			Required: m.Traits.has(traitRequired),
			Location: location,
			WireName: wireName,
			Docs:     plainText(m.Traits.text(traitDocumentation)),
		})
	}
	return converted, nil
}

// memberLocation says where a member travels, and its header or query name.
func memberLocation(t traits) (model.Location, string) {
	switch {
	case t.has(traitHTTPHeader):
		return model.Header, t.text(traitHTTPHeader)
	case t.has(traitPrefixHeaders):
		return model.Header, t.text(traitPrefixHeaders)
	case t.has(traitHTTPQuery):
		return model.Query, t.text(traitHTTPQuery)
	case t.has(traitQueryParams):
		return model.Query, ""
	case t.has(traitHTTPLabel):
		return model.URI, ""
	case t.has(traitHTTPPayload):
		return model.Payload, ""
	default:
		return model.Body, ""
	}
}

// enumValues lists a Smithy 2 enum's or intEnum's values, in model order.
func enumValues(s *shape) []string {
	var values []string
	for _, m := range s.Members {
		raw, found := m.Traits[traitEnumValue]
		if !found {
			values = append(values, m.Name)
			continue
		}
		var text string
		if json.Unmarshal(raw, &text) == nil {
			values = append(values, text)
			continue
		}
		values = append(values, string(raw))
	}
	return values
}

// legacyEnum reads a Smithy 1 enum trait on a string.
func legacyEnum(t traits) ([]string, error) {
	var definitions []struct {
		Value string `json:"value"`
	}
	if _, err := t.decode(traitEnum, &definitions); err != nil {
		return nil, err
	}
	var values []string
	for _, definition := range definitions {
		values = append(values, definition.Value)
	}
	return values, nil
}

func constraints(t traits) (*model.Constraints, error) {
	var length struct {
		Min *int64 `json:"min"`
		Max *int64 `json:"max"`
	}
	var valueRange struct {
		Min *float64 `json:"min"`
		Max *float64 `json:"max"`
	}
	hasLength, err := t.decode(traitLength, &length)
	if err != nil {
		return nil, err
	}
	hasRange, err := t.decode(traitRange, &valueRange)
	if err != nil {
		return nil, err
	}
	pattern := t.text(traitPattern)
	if !hasLength && !hasRange && pattern == "" {
		return nil, nil
	}
	return &model.Constraints{
		MinLength: length.Min,
		MaxLength: length.Max,
		Min:       valueRange.Min,
		Max:       valueRange.Max,
		Pattern:   pattern,
	}, nil
}

// shapeName is the part of a shape ID after the "#".
func shapeName(id string) string {
	_, name, found := strings.Cut(id, "#")
	if !found {
		return id
	}
	return name
}
