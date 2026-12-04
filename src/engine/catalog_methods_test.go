package engine

import (
	"encoding/json"
	"errors"
	"io/fs"
	"testing"
	"testing/fstest"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/model"
	"github.com/AndrewFarber/slipwork/src/engine/rpc"
)

// testRelease is the one release of test-emulator with a catalog.
var testRelease = instance.Release{Product: "test-emulator", Version: "2.0.0"}

// testCatalogs holds a catalog for test-emulator 2.0.0: a widgets service
// whose Missing operation the test invoker answers with 501.
func testCatalogs(t *testing.T) *catalog.Store {
	t.Helper()
	encode := func(v any) *fstest.MapFile {
		data, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		return &fstest.MapFile{Data: data}
	}
	files := fstest.MapFS{
		"2.0.0/catalog.json": encode(catalog.Catalog{
			Release: testRelease,
			Services: []catalog.ServiceCoverage{{Service: "widgets", Name: "Widgets", Operations: []catalog.Coverage{
				{Operation: "Echo", Level: catalog.Works},
				{Operation: "Missing", Level: catalog.Works},
			}}},
			ResourceTypes: []catalog.ResourceTypeCoverage{
				{ResourceType: "Test::Widgets::Thing", Level: catalog.Works, Notes: "Created."},
			},
		}),
		"2.0.0/widgets.json": encode(model.Service{
			ID:   "widgets",
			Name: "Widgets",
			Operations: []model.Operation{
				{Name: "Echo", Input: "w#EchoInput", Output: "w#EchoInput"},
				{Name: "Missing"},
			},
			Schemas: map[model.SchemaID]model.Schema{
				"w#EchoInput": {ID: "w#EchoInput", Type: model.Structure, Members: []model.Member{
					{Name: "Name", Schema: "w#Name", Location: model.Body},
				}},
				"w#Name": {ID: "w#Name", Type: model.String},
			},
		}),
	}
	return catalog.NewStore(map[instance.Product]fs.FS{"test-emulator": files})
}

func TestInstancesAssumeTheLatestCatalogedRelease(t *testing.T) {
	c := startEngine(t)

	attached := resultOf(t, c.request("instances.attach", map[string]any{"product": "test-emulator", "port": 9701})).(map[string]any)

	release := attached["release"].(map[string]any)
	if release["version"] != "2.0.0" || attached["releaseBasis"] != "assumed" {
		t.Errorf("attached = %v, want release 2.0.0 assumed (rule 6)", attached)
	}
	listed := resultOf(t, c.request("instances.list", nil)).([]any)
	if listed[0].(map[string]any)["releaseBasis"] != "assumed" {
		t.Errorf("listed = %v, want the release assumed there too", listed)
	}
}

func TestServicesListAndDescribe(t *testing.T) {
	c := startEngine(t)
	resultOf(t, c.request("instances.attach", map[string]any{"product": "test-emulator", "port": 9702}))
	id := "test-emulator:9702"

	listed := resultOf(t, c.request("services.list", map[string]any{"instance": id})).(map[string]any)
	services := listed["services"].([]any)
	widgets := services[0].(map[string]any)
	counts := widgets["counts"].(map[string]any)
	if widgets["service"] != "widgets" || widgets["operations"] != float64(2) || counts["works"] != float64(2) {
		t.Errorf("services.list = %v", listed)
	}

	// A 501 lowers Missing to none, for this instance.
	errorData(t, c.request("call", map[string]any{"instance": id, "service": "widgets", "operation": "Missing"}))

	described := resultOf(t, c.request("services.describe", map[string]any{"instance": id, "service": "widgets"})).(map[string]any)
	operations := described["operations"].([]any)
	missing := operations[1].(map[string]any)
	if missing["name"] != "Missing" || missing["coverage"].(map[string]any)["level"] != "none" {
		t.Errorf("Missing = %v, want level none after its 501 (rule 8)", missing)
	}
	echo := operations[0].(map[string]any)
	if echo["input"] != "w#EchoInput" || echo["coverage"].(map[string]any)["level"] != "works" {
		t.Errorf("Echo = %v", echo)
	}

	recounted := resultOf(t, c.request("services.list", map[string]any{"instance": id})).(map[string]any)
	recount := recounted["services"].([]any)[0].(map[string]any)["counts"].(map[string]any)
	if recount["works"] != float64(1) || recount["none"] != float64(1) {
		t.Errorf("counts after the 501 = %v, want 1 works and 1 none", recount)
	}
}

func TestSchemasGet(t *testing.T) {
	c := startEngine(t)
	resultOf(t, c.request("instances.attach", map[string]any{"product": "test-emulator", "port": 9703}))

	schemas := resultOf(t, c.request("schemas.get", map[string]any{
		"instance": "test-emulator:9703", "service": "widgets", "ids": []string{"w#EchoInput"},
	})).([]any)

	if len(schemas) != 2 || schemas[0].(map[string]any)["id"] != "w#EchoInput" || schemas[1].(map[string]any)["id"] != "w#Name" {
		t.Errorf("schemas.get = %v, want EchoInput and the Name it reaches", schemas)
	}
}

func TestCatalogErrorsCarryTheOntologysKinds(t *testing.T) {
	c := startEngine(t)
	resultOf(t, c.request("instances.attach", map[string]any{"product": "test-emulator", "port": 9704}))
	id := "test-emulator:9704"

	cases := []struct {
		label  string
		method string
		params map[string]any
		kind   rpc.ErrorKind
	}{
		{"an unknown service", "services.describe", map[string]any{"instance": id, "service": "gadgets"}, rpc.NotFound},
		{"an unknown schema", "schemas.get", map[string]any{"instance": id, "service": "widgets", "ids": []string{"w#Nope"}}, rpc.NotFound},
		{"no schema IDs", "schemas.get", map[string]any{"instance": id, "service": "widgets", "ids": []string{}}, rpc.Invalid},
		{"an unknown instance", "services.list", map[string]any{"instance": "test-emulator:9799"}, rpc.NotFound},
	}
	for _, tc := range cases {
		kind, _ := errorData(t, c.request(tc.method, tc.params))
		if kind != string(tc.kind) {
			t.Errorf("%s: kind = %q, want %q", tc.label, kind, tc.kind)
		}
	}
}

func TestToRPCErrorWithoutACatalogIsUnavailable(t *testing.T) {
	err := ToRPCError(catalog.ErrNoCatalog)
	var rpcErr *rpc.Error
	if !errors.As(err, &rpcErr) || rpcErr.Kind != rpc.Unavailable {
		t.Errorf("ToRPCError(ErrNoCatalog) = %v, want unavailable", err)
	}
}

func TestResourceTypesList(t *testing.T) {
	c := startEngine(t)
	resultOf(t, c.request("instances.attach", map[string]any{"product": "test-emulator", "port": 9707}))

	listed := resultOf(t, c.request("resourceTypes.list", map[string]any{"instance": "test-emulator:9707"})).(map[string]any)

	if listed["release"].(map[string]any)["version"] != "2.0.0" || listed["releaseBasis"] != "assumed" {
		t.Errorf("release = %v, %v, want 2.0.0 assumed", listed["release"], listed["releaseBasis"])
	}
	resourceTypes := listed["resourceTypes"].([]any)
	if len(resourceTypes) != 1 {
		t.Fatalf("resourceTypes = %v, want the catalog's one", resourceTypes)
	}
	thing := resourceTypes[0].(map[string]any)
	if thing["resourceType"] != "Test::Widgets::Thing" || thing["level"] != "works" || thing["notes"] != "Created." {
		t.Errorf("resource type = %v, want Test::Widgets::Thing, works, with its notes", thing)
	}
}

func TestResourceTypesListWithoutACatalogIsEmpty(t *testing.T) {
	store := catalog.NewStore(nil)

	listed := store.ListResourceTypes(instance.Status{Release: instance.Release{Product: "none", Version: "1"}})

	if listed.ResourceTypes == nil || len(listed.ResourceTypes) != 0 {
		t.Errorf("ResourceTypes = %#v, want an empty list, not null", listed.ResourceTypes)
	}
}
