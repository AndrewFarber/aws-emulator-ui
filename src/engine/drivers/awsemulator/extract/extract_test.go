package extract

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/model"
)

// useFixture points Folders at the fixture's one service for a test.
func useFixture(t *testing.T) {
	t.Helper()
	saved := Folders
	Folders = map[model.ServiceID]string{"thing": "service-thing"}
	t.Cleanup(func() { Folders = saved })
}

var fixtureRelease = instance.Release{Product: "aws-emulator", Version: "9.9.9"}

func extractFixture(t *testing.T) Result {
	t.Helper()
	useFixture(t)
	result, err := Extract(Input{
		Release:  fixtureRelease,
		Source:   "testdata/source",
		Commit:   "abc123",
		Manifest: "testdata/manifest.jsonl",
		Fidelity: "v1.0.0",
	})
	if err != nil {
		t.Fatalf("Extract: %v", err)
	}
	return result
}

func coverageOf(t *testing.T, result Result, operation string) catalog.Coverage {
	t.Helper()
	for _, coverage := range result.Catalog.Services[0].Operations {
		if coverage.Operation == operation {
			return coverage
		}
	}
	t.Fatalf("no coverage for %s", operation)
	return catalog.Coverage{}
}

func TestExtractLevels(t *testing.T) {
	result := extractFixture(t)

	tests := map[string]catalog.Level{
		"Works":    catalog.Partial, // the second open issue names it too
		"HasIssue": catalog.Partial,
		"Stubbed":  catalog.None,
		"Skipped":  catalog.None,
		"Missing":  catalog.None,
	}
	for operation, want := range tests {
		if got := coverageOf(t, result, operation).Level; got != want {
			t.Errorf("%s: level %q, want %q", operation, got, want)
		}
	}
	if n := len(result.Catalog.Services[0].Operations); n != 5 {
		t.Errorf("%d operations, want every modeled one (5)", n)
	}
}

func TestExtractWorksWithoutIssues(t *testing.T) {
	useFixture(t)
	source := t.TempDir()
	copyTree(t, "testdata/source/services", filepath.Join(source, "services"))

	result, err := Extract(Input{Release: fixtureRelease, Source: source, Commit: "abc123"})
	if err != nil {
		t.Fatal(err)
	}

	if got := coverageOf(t, result, "Works").Level; got != catalog.Works {
		t.Errorf("Works: level %q, want works with no open issues", got)
	}
}

func TestExtractNotes(t *testing.T) {
	result := extractFixture(t)

	tests := map[string]string{
		"Works":    "Does the thing, and answers 200.",
		"HasIssue": "Does most of the `thing`.",
		"Stubbed":  stubNotes,
		"Skipped":  "Not wired: the emulator has no handler for it. Has a @streaming event-stream output member.",
		"Missing":  "The emulator's source has no handler for it.",
	}
	for operation, want := range tests {
		if got := coverageOf(t, result, operation).Notes; got != want {
			t.Errorf("%s: notes %q, want %q", operation, got, want)
		}
	}
}

func TestExtractIssuesAndTests(t *testing.T) {
	result := extractFixture(t)

	hasIssue := coverageOf(t, result, "HasIssue")
	if len(hasIssue.Issues) != 1 || hasIssue.Issues[0].Title != "HasIssue is slow (1 cause)" ||
		!strings.HasSuffix(hasIssue.Issues[0].ID, "hasissue-is-slow.md") {
		t.Errorf("HasIssue issues = %+v", hasIssue.Issues)
	}
	if issues := coverageOf(t, result, "Works").Issues; len(issues) != 1 {
		t.Errorf("Works issues = %+v, want only this service's issue", issues)
	}

	if got := coverageOf(t, result, "Works").Tests; got != 2 {
		t.Errorf("Works tests = %d, want 2 (a test naming it twice counts once)", got)
	}
	if got := coverageOf(t, result, "HasIssue").Tests; got != 1 {
		t.Errorf("HasIssue tests = %d, want 1", got)
	}
	if got := coverageOf(t, result, "Missing").Tests; got != 0 {
		t.Errorf("Missing tests = %d, want 0", got)
	}
}

func TestExtractCatalogAndModel(t *testing.T) {
	result := extractFixture(t)

	got := result.Catalog
	if got.Release != fixtureRelease || got.Source != "abc123" || got.Fidelity != "v1.0.0" {
		t.Errorf("catalog = %+v", got)
	}
	if len(result.Models) != 1 || result.Models[0].ID != "thing" {
		t.Fatalf("models = %+v", result.Models)
	}
	name := result.Models[0].Schemas["example.thing#Name"]
	if name.Type != model.Enum {
		t.Errorf("Name is %q: the local additions weren't merged", name.Type)
	}
}

func TestExtractMergesEveryLocalAdditionsFile(t *testing.T) {
	useFixture(t)
	source := t.TempDir()
	copyTree(t, "testdata/source/services", filepath.Join(source, "services"))
	more := filepath.Join(source, "services/service-thing/smithy-model/local-additions-input.json")
	input := `{"smithy": "2.0", "shapes": {"example.thing#Input": {"type": "structure", "members": {
		"Name": {"target": "example.thing#Name"}, "Size": {"target": "smithy.api#Integer"}}}}}`
	if err := os.WriteFile(more, []byte(input), 0o644); err != nil {
		t.Fatal(err)
	}

	result, err := Extract(Input{Release: fixtureRelease, Source: source, Commit: "abc123"})
	if err != nil {
		t.Fatalf("Extract: %v", err)
	}

	schemas := result.Models[0].Schemas
	if got := len(schemas["example.thing#Input"].Members); got != 2 {
		t.Errorf("Input has %d members, want 2: local-additions-input.json wasn't merged", got)
	}
	if got := schemas["example.thing#Name"].Type; got != model.Enum {
		t.Errorf("Name is %q: local-additions.json wasn't merged", got)
	}
}

func TestExtractRefusesAHandlerTheModelLacks(t *testing.T) {
	useFixture(t)
	source := t.TempDir()
	copyTree(t, "testdata/source/services", filepath.Join(source, "services"))
	extra := filepath.Join(source, "services/service-thing/src/ops/extra.rs")
	if err := os.WriteFile(extra, []byte("//! @op Extra\n//! Not modeled.\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	_, err := Extract(Input{Release: fixtureRelease, Source: source, Commit: "abc123"})

	if err == nil || !strings.Contains(err.Error(), "Extra") {
		t.Errorf("err = %v, want one naming Extra", err)
	}
}

func TestWriteReplacesOtherReleases(t *testing.T) {
	result := extractFixture(t)
	dir := t.TempDir()
	old := filepath.Join(dir, "1.0.0")
	if err := os.MkdirAll(old, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(old, catalogFile), []byte("{}"), 0o644); err != nil {
		t.Fatal(err)
	}
	readme := filepath.Join(dir, "README.md")
	if err := os.WriteFile(readme, []byte("kept"), 0o644); err != nil {
		t.Fatal(err)
	}
	unrelated := filepath.Join(dir, "notes")
	if err := os.MkdirAll(unrelated, 0o755); err != nil {
		t.Fatal(err)
	}

	if err := Write(result, dir); err != nil {
		t.Fatal(err)
	}

	for _, path := range []string{"9.9.9/catalog.json", "9.9.9/thing.json", "README.md", "notes"} {
		if _, err := os.Stat(filepath.Join(dir, path)); err != nil {
			t.Errorf("%s: %v", path, err)
		}
	}
	if _, err := os.Stat(old); !os.IsNotExist(err) {
		t.Errorf("the older release's catalog is still there (%v)", err)
	}
}

// copyTree copies a folder of fixtures.
func copyTree(t *testing.T, from, to string) {
	t.Helper()
	err := filepath.WalkDir(from, func(path string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		relative, err := filepath.Rel(from, path)
		if err != nil {
			return err
		}
		target := filepath.Join(to, relative)
		if entry.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		return os.WriteFile(target, data, 0o644)
	})
	if err != nil {
		t.Fatal(err)
	}
}
