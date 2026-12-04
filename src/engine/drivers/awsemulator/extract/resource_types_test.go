package extract

import (
	"testing"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
)

func TestExtractResourceTypes(t *testing.T) {
	result := extractFixture(t)

	got := map[string]catalog.ResourceTypeCoverage{}
	var names []string
	for _, coverage := range result.Catalog.ResourceTypes {
		got[coverage.ResourceType] = coverage
		names = append(names, coverage.ResourceType)
	}

	tests := []struct {
		name   string
		level  catalog.Level
		issues int
		why    string
	}{
		{"AWS::S3::Bucket", catalog.Works, 0, "provisioned, no open issue"},
		{"AWS::Lambda::Function", catalog.Partial, 1, "provisioned, with an open issue naming it"},
		{"AWS::Glue::Job", catalog.None, 0, "recognised but declared-only"},
		{"AWS::KMS::Key", catalog.Works, 0, "dispatched by provisioner_for through a constant defined elsewhere"},
		{"AWS::Events::EventBus", catalog.Works, 0, "dispatched through a module-qualified constant, over several lines"},
		{"AWS::CDK::Metadata", catalog.Works, 0, "built in"},
		{"AWS::CloudFormation::CustomResource", catalog.Partial, 1, "custom resources, with an open issue about them"},
	}
	for _, test := range tests {
		coverage, found := got[test.name]
		if !found {
			t.Errorf("%s: missing (%s)", test.name, test.why)
			continue
		}
		if coverage.Level != test.level || len(coverage.Issues) != test.issues || coverage.Notes == "" {
			t.Errorf("%s = %+v, want %s with %d issues (%s)", test.name, coverage, test.level, test.issues, test.why)
		}
	}

	for _, unlisted := range []string{"AWS::SWF::Domain", "AWS::Made::Up"} {
		if _, found := got[unlisted]; found {
			t.Errorf("%s is listed, but the release doesn't recognise it", unlisted)
		}
	}
	for i := 1; i < len(names); i++ {
		if names[i-1] >= names[i] {
			t.Fatalf("resource types aren't sorted: %v", names)
		}
	}
}

func TestSourcePaths(t *testing.T) {
	useFixture(t)

	paths := SourcePaths()

	want := []string{
		"/services/service-thing/",
		// All of it: provisioner_for's type constants are defined throughout.
		"/services/service-com-amazonaws-cloudformation-cloudformation/src/state/",
		"/issues/things-that-do-not-work/",
	}
	for _, path := range want {
		found := false
		for _, got := range paths {
			found = found || got == path
		}
		if !found {
			t.Errorf("SourcePaths() = %v, missing %s", paths, path)
		}
	}
}
