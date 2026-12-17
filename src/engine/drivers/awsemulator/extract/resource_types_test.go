package extract

import (
	"os"
	"path/filepath"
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
		{"AWS::AppConfig::Environment", catalog.Works, 0, "named by constant in a provisioning module"},
		{"AWS::KMS::Key", catalog.Works, 0, "recognised and dispatched through a constant defined elsewhere"},
		{"AWS::Events::EventBus", catalog.Works, 0, "recognised and dispatched through a module-qualified constant"},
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

// writeSourceFile writes a file under a temporary source checkout.
func writeSourceFile(t *testing.T, source, path, content string) {
	t.Helper()
	full := filepath.Join(source, path)
	if err := os.MkdirAll(filepath.Dir(full), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(full, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestDispatchedTypesFindsProvisionerForInEitherFile(t *testing.T) {
	const dispatch = "const KMS_KEY: &str = \"AWS::KMS::Key\";\n" +
		"fn provisioner_for(resource_type: &str) -> Option<Provisioner> {\n" +
		"    match resource_type {\n        KMS_KEY => Some(Provisioner::KmsKey),\n        _ => None,\n    }\n}\n"
	// Releases up to 1.0.1046 kept provisioner_for in provisioner.rs; later
	// ones moved it to a file of its own in the provisioner folder.
	for _, path := range dispatchFiles {
		t.Run(filepath.Base(path), func(t *testing.T) {
			source := t.TempDir()
			writeSourceFile(t, source, path, dispatch)

			constants, err := typeConstantsUnder(filepath.Join(source, cloudFormationState))
			if err != nil {
				t.Fatal(err)
			}

			found, err := dispatchedTypes(source, constants)
			if err != nil {
				t.Fatal(err)
			}
			if !found["AWS::KMS::Key"] {
				t.Errorf("dispatchedTypes() = %v, want AWS::KMS::Key", found)
			}
		})
	}
}

func TestDispatchedTypesRefusesASourceWithoutProvisionerFor(t *testing.T) {
	source := t.TempDir()
	writeSourceFile(t, source, filepath.Join(cloudFormationState, "provisioner.rs"), "fn something_else() {}\n")

	_, err := dispatchedTypes(source, nil)
	if err == nil {
		t.Error("dispatchedTypes() succeeded, want an error: every created type would read as declared-only")
	}
}
