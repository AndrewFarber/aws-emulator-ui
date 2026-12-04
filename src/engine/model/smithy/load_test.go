package smithy

import (
	"errors"
	"os"
	"slices"
	"testing"

	"github.com/AndrewFarber/slipwork/src/engine/model"
)

func loadFixture(t *testing.T) model.Service {
	t.Helper()
	service, err := Load("aws", readFile(t, "testdata/model.json"), readFile(t, "testdata/additions.json"))
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	return service
}

func readFile(t *testing.T, path string) []byte {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func TestLoadService(t *testing.T) {
	service := loadFixture(t)

	if service.ID != "thingstore" {
		t.Errorf("ID = %q, want the sdkId lowercased without spaces", service.ID)
	}
	if service.Cloud != "aws" || service.Name != "Example Thing Store" {
		t.Errorf("Cloud, Name = %q, %q", service.Cloud, service.Name)
	}
	if service.Protocol != "restJson1" || service.APIVersion != "2024-01-01" {
		t.Errorf("Protocol, APIVersion = %q, %q", service.Protocol, service.APIVersion)
	}
	if service.Docs != "Stores things." {
		t.Errorf("Docs = %q", service.Docs)
	}

	var names []string
	for _, operation := range service.Operations {
		names = append(names, operation.Name)
	}
	if want := []string{"GetFolder", "ListThings", "PutThing"}; !slices.Equal(names, want) {
		t.Errorf("operations = %v, want %v (including the resource's, its lifecycle ones too, sorted)", names, want)
	}
}

func TestLoadOperation(t *testing.T) {
	service := loadFixture(t)

	put, found := service.Operation("PutThing")
	if !found {
		t.Fatal("PutThing not found")
	}
	if put.Input != "example.storage#PutThingInput" || put.Output != "" {
		t.Errorf("Input, Output = %q, %q; a Unit output is none", put.Input, put.Output)
	}
	if !slices.Equal(put.Errors, []model.SchemaID{"example.storage#NoSuchFolder"}) {
		t.Errorf("Errors = %v", put.Errors)
	}
	if put.Docs != "Puts one thing.\n- Fast.\n- Safe." {
		t.Errorf("Docs = %q", put.Docs)
	}

	list, _ := service.Operation("ListThings")
	want := model.Pagination{InputToken: "Next", OutputToken: "Next", Items: "Things", PageSize: "Limit"}
	if list.Pagination == nil || *list.Pagination != want {
		t.Errorf("Pagination = %+v, want %+v (the service's defaults filled in)", list.Pagination, want)
	}

	if _, found := service.Operation("Nothing"); found {
		t.Error("Operation found an operation that isn't there")
	}
}

func TestLoadMembersKeepOrderAndLocation(t *testing.T) {
	service := loadFixture(t)

	input := service.Schemas["example.storage#PutThingInput"]
	want := []model.Member{
		{Name: "Zone", Schema: "example.storage#Zone", Required: true, Location: model.URI},
		{Name: "Again", Schema: "smithy.api#String", Location: model.Header, WireName: "If-Again"},
		{Name: "Mode", Schema: "example.storage#Mode", Location: model.Query, WireName: "mode"},
		{Name: "Thing", Schema: "example.storage#Thing", Location: model.Payload},
	}
	if !slices.Equal(input.Members, want) {
		t.Errorf("members =\n%+v\nwant\n%+v", input.Members, want)
	}
}

func TestLoadSchemaTypes(t *testing.T) {
	service := loadFixture(t)

	tests := []struct {
		id   model.SchemaID
		want model.SchemaType
	}{
		{"example.storage#Things", model.List},
		{"example.storage#Labels", model.Map},
		{"example.storage#Filter", model.Union},
		{"example.storage#Zone", model.Enum},
		{"example.storage#Mode", model.Enum},
		{"example.storage#Name", model.String},
		{"smithy.api#String", model.String},
		{"smithy.api#PrimitiveInteger", model.Integer},
		{"smithy.api#Unit", model.Structure},
	}
	for _, test := range tests {
		if got := service.Schemas[test.id].Type; got != test.want {
			t.Errorf("%s: type %q, want %q", test.id, got, test.want)
		}
	}

	if got := service.Schemas["example.storage#Zone"].Enum; !slices.Equal(got, []string{"north", "south"}) {
		t.Errorf("Smithy 1 enum values = %v", got)
	}
	labels := service.Schemas["example.storage#Labels"]
	if labels.Key != "smithy.api#String" || labels.Element != "smithy.api#String" {
		t.Errorf("map key, element = %q, %q", labels.Key, labels.Element)
	}

	name := service.Schemas["example.storage#Name"].Constraints
	if name == nil || *name.MinLength != 1 || *name.MaxLength != 63 || name.Pattern != "^[a-z]+$" {
		t.Errorf("constraints = %+v", name)
	}
}

func TestLoadRecursiveSchema(t *testing.T) {
	service := loadFixture(t)

	parts := service.Schemas["example.storage#Parts"]
	if parts.Element != "example.storage#Thing" {
		t.Errorf("Parts element = %q: the recursion back to Thing must load", parts.Element)
	}
	if len(service.Schemas["example.storage#Thing"].Members) != 4 {
		t.Error("Thing lost its members")
	}
}

func TestLoadAdditions(t *testing.T) {
	service := loadFixture(t)

	mode := service.Schemas["example.storage#Mode"]
	if want := []string{"fast", "slow", "paused"}; !slices.Equal(mode.Enum, want) {
		t.Errorf("Mode = %v, want %v: an addition replaces the model's shape", mode.Enum, want)
	}
	if len(service.Schemas["example.storage#Thing"].Members) != 4 {
		t.Error("an empty structure in the additions replaced a modeled one; it is only a stub")
	}
}

func TestLoadEveryReachedSchemaIsThere(t *testing.T) {
	service := loadFixture(t)

	for _, schema := range service.Schemas {
		reached := []model.SchemaID{schema.Element, schema.Key}
		for _, member := range schema.Members {
			reached = append(reached, member.Schema)
		}
		for _, id := range reached {
			if _, found := service.Schemas[id]; id != "" && !found {
				t.Errorf("%s reaches %s, which isn't in Schemas", schema.ID, id)
			}
		}
	}
}

func TestLoadRefuses(t *testing.T) {
	tests := map[string]string{
		"not Smithy 2":      `{"smithy": "1.0", "shapes": {}}`,
		"no service":        `{"smithy": "2.0", "shapes": {}}`,
		"missing target":    `{"smithy": "2.0", "shapes": {"a#S": {"type": "service", "operations": [{"target": "a#Op"}]}, "a#Op": {"type": "operation", "input": {"target": "a#Missing"}}}}`,
		"outside the model": `{"smithy": "2.0", "shapes": {"a#S": {"type": "service", "operations": [{"target": "b#Elsewhere"}]}}}`,
	}
	for name, doc := range tests {
		t.Run(name, func(t *testing.T) {
			if _, err := Load("aws", []byte(doc)); err == nil {
				t.Error("Load succeeded")
			}
		})
	}

	_, err := Load("aws", []byte(`{"smithy": "2.0", "shapes": {}}`))
	if !errors.Is(err, ErrNoService) {
		t.Errorf("err = %v, want ErrNoService", err)
	}
}
