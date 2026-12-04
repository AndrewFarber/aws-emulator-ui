package cdk

import (
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
)

// testCoverage is a release that creates buckets, has an issue open for
// functions, leaves Glue jobs declared-only, and has issues open for custom
// resources.
func testCoverage(resourceType string) catalog.ResourceTypeCoverage {
	levels := map[string]catalog.Level{
		"AWS::S3::Bucket":                     catalog.Works,
		"AWS::Lambda::Function":               catalog.Partial,
		"AWS::Glue::Job":                      catalog.None,
		"AWS::CloudFormation::CustomResource": catalog.Partial,
	}
	level, found := levels[resourceType]
	if !found {
		level = catalog.Unknown
	}
	return catalog.ResourceTypeCoverage{ResourceType: resourceType, Level: level}
}

func writeAssembly(t *testing.T, files map[string]string) string {
	t.Helper()
	dir := t.TempDir()
	for name, content := range files {
		path := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func TestCheckAssembly(t *testing.T) {
	assembly := writeAssembly(t, map[string]string{
		"App.template.json": `{"Resources": {
			"Bucket": {"Type": "AWS::S3::Bucket", "Metadata": {"aws:cdk:path": "App/Bucket/Resource"}},
			"Seed": {"Type": "Custom::AWS"},
			"Handler": {"Type": "AWS::Lambda::Function"},
			"Nested": {"Type": "AWS::CloudFormation::Stack"}
		}}`,
		"AppNested.nested.template.json": `{"Resources": {
			"Job": {"Type": "AWS::Glue::Job"},
			"Greeting": {"Type": "AWS::CloudFormation::CustomResource"}
		}}`,
		// Asset folders hold code and files, never templates to check.
		"asset.abc/fake.template.json": `{"Resources": {"Fake": {"Type": "AWS::Glue::Job"}}}`,
	})

	checked, err := CheckAssembly(assembly, testCoverage)
	if err != nil {
		t.Fatal(err)
	}

	var order []string
	for _, resource := range checked {
		order = append(order, resource.LogicalID+":"+string(resource.Coverage.Level))
	}
	want := []string{
		"Job:none",
		"Handler:partial", "Seed:partial", "Greeting:partial",
		"Nested:unknown",
		"Bucket:works",
	}
	if len(order) != len(want) {
		t.Fatalf("checked %v, want %v", order, want)
	}
	for i := range want {
		if order[i] != want[i] {
			t.Fatalf("checked %v, want %v: least covered first, then by template and logical ID", order, want)
		}
	}

	for _, resource := range checked {
		switch resource.LogicalID {
		case "Seed":
			if resource.Type != "Custom::AWS" || resource.Coverage.ResourceType != "AWS::CloudFormation::CustomResource" {
				t.Errorf("Seed = %+v: a Custom:: type is looked up as the custom-resource type, and keeps its own name", resource)
			}
		case "Bucket":
			if resource.Path != "App/Bucket/Resource" || resource.Template != "App.template.json" {
				t.Errorf("Bucket = %+v, want its CDK path and template", resource)
			}
		case "Job":
			if resource.Template != "AppNested.nested.template.json" {
				t.Errorf("Job = %+v, want it from the nested template", resource)
			}
		}
	}
}

func TestCheckAssemblyRefusesAFolderWithoutTemplates(t *testing.T) {
	_, err := CheckAssembly(writeAssembly(t, map[string]string{"manifest.json": "{}"}), testCoverage)

	if !errors.Is(err, ErrNoTemplates) {
		t.Errorf("err = %v, want ErrNoTemplates", err)
	}
}
