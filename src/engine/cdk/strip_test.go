package cdk

import (
	"encoding/json"
	"errors"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
)

func parse(t *testing.T, s string) map[string]any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal([]byte(s), &m); err != nil {
		t.Fatal(err)
	}
	return m
}

func TestStripTemplateRemovesCustomResourceTypes(t *testing.T) {
	tpl := parse(t, `{"Resources": {
		"Bucket":   {"Type": "AWS::S3::Bucket"},
		"AutoDel":  {"Type": "Custom::S3AutoDeleteObjects"},
		"Provider": {"Type": "AWS::CloudFormation::CustomResource"},
		"Fn":       {"Type": "AWS::Lambda::Function"}
	}}`)
	var r StripReport
	if !StripTemplate(tpl, "t.json", nil, &r) {
		t.Fatal("expected template to change")
	}
	got := slices.Sorted(maps.Keys(tpl["Resources"].(map[string]any)))
	if want := []string{"Bucket", "Fn"}; !reflect.DeepEqual(got, want) {
		t.Errorf("remaining resources = %v, want %v", got, want)
	}
	want := []StrippedResource{
		{"t.json", "AutoDel", "Custom::S3AutoDeleteObjects"},
		{"t.json", "Provider", "AWS::CloudFormation::CustomResource"},
	}
	if !reflect.DeepEqual(r.Stripped, want) {
		t.Errorf("stripped = %v, want %v", r.Stripped, want)
	}
}

func TestStripTemplateNoCustomResourcesIsUnchanged(t *testing.T) {
	tpl := parse(t, `{"Resources": {"Bucket": {"Type": "AWS::S3::Bucket"}}}`)
	var r StripReport
	if StripTemplate(tpl, "t.json", nil, &r) {
		t.Error("expected no change")
	}
}

func TestStripTemplateKeep(t *testing.T) {
	tpl := parse(t, `{"Resources": {
		"Seed": {"Type": "Custom::AWS"},
		"Drop": {"Type": "Custom::AWS"}
	}}`)
	var r StripReport
	StripTemplate(tpl, "t.json", map[string]bool{"Seed": true}, &r)
	if got := slices.Sorted(maps.Keys(tpl["Resources"].(map[string]any))); !reflect.DeepEqual(got, []string{"Seed"}) {
		t.Errorf("remaining = %v, want [Seed]", got)
	}
}

func TestStripTemplateCleansDependsOn(t *testing.T) {
	tpl := parse(t, `{"Resources": {
		"CR":   {"Type": "Custom::X"},
		"Keep": {"Type": "AWS::SQS::Queue"},
		"A": {"Type": "AWS::SNS::Topic", "DependsOn": "CR"},
		"B": {"Type": "AWS::SNS::Topic", "DependsOn": ["CR", "Keep"]},
		"C": {"Type": "AWS::SNS::Topic", "DependsOn": ["CR"]}
	}}`)
	var r StripReport
	StripTemplate(tpl, "t.json", nil, &r)
	res := tpl["Resources"].(map[string]any)
	if _, ok := res["A"].(map[string]any)["DependsOn"]; ok {
		t.Error("A: DependsOn string should be removed")
	}
	if got := res["B"].(map[string]any)["DependsOn"]; !reflect.DeepEqual(got, []any{"Keep"}) {
		t.Errorf("B: DependsOn = %v, want [Keep]", got)
	}
	if _, ok := res["C"].(map[string]any)["DependsOn"]; ok {
		t.Error("C: empty DependsOn list should be removed")
	}
	if len(r.Blockers) != 0 {
		t.Errorf("DependsOn alone must not block: %v", r.Blockers)
	}
}

func TestStripTemplateDropsOutputs(t *testing.T) {
	tpl := parse(t, `{
		"Resources": {"CR": {"Type": "Custom::X"}, "B": {"Type": "AWS::S3::Bucket"}},
		"Outputs": {
			"ViaGetAtt":    {"Value": {"Fn::GetAtt": ["CR", "Greeting"]}},
			"ViaGetAttStr": {"Value": {"Fn::GetAtt": "CR.Greeting"}},
			"ViaRef":       {"Value": {"Ref": "CR"}},
			"ViaSub":       {"Value": {"Fn::Sub": "x-${CR.Greeting}"}},
			"Unrelated":    {"Value": {"Ref": "B"}}
		}
	}`)
	var r StripReport
	StripTemplate(tpl, "t.json", nil, &r)
	if got := slices.Sorted(maps.Keys(tpl["Outputs"].(map[string]any))); !reflect.DeepEqual(got, []string{"Unrelated"}) {
		t.Errorf("remaining outputs = %v, want [Unrelated]", got)
	}
	if len(r.Dropped) != 4 {
		t.Errorf("dropped = %v, want 4", r.Dropped)
	}
}

func TestStripTemplateBlocksResourcesUsingStrippedValues(t *testing.T) {
	tpl := parse(t, `{"Resources": {
		"CR": {"Type": "Custom::X"},
		"Param": {"Type": "AWS::SSM::Parameter",
		          "Properties": {"Value": {"Fn::GetAtt": ["CR", "Out"]}}}
	}}`)
	var r StripReport
	StripTemplate(tpl, "t.json", nil, &r)
	want := []Blocker{{Template: "t.json", LogicalID: "Param", Uses: []string{"CR"}}}
	if !reflect.DeepEqual(r.Blockers, want) {
		t.Errorf("blockers = %v, want %v", r.Blockers, want)
	}
}

func TestReferencesSubVariablesShadowLogicalIDs(t *testing.T) {
	ids := map[string]bool{"CR": true}
	node := parse(t, `{"Fn::Sub": ["${CR}-suffix", {"CR": "literal"}]}`)
	if got := References(node, ids); len(got) != 0 {
		t.Errorf("shadowed Sub variable reported as reference: %v", got)
	}
	node = parse(t, `{"Fn::Sub": ["${CR}-${Other}", {"Other": "literal"}]}`)
	if got := References(node, ids); !reflect.DeepEqual(got, []string{"CR"}) {
		t.Errorf("References = %v, want [CR]", got)
	}
}

func writeFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestStripAssembly(t *testing.T) {
	src := filepath.Join(t.TempDir(), "cdk.out")
	writeFile(t, filepath.Join(src, "manifest.json"), `{}`)
	writeFile(t, filepath.Join(src, "Stack.template.json"),
		`{"Resources": {"CR": {"Type": "Custom::X"}, "Big": {"Type": "AWS::SQS::Queue", "Properties": {"N": 12345678901234567890}}}}`)
	writeFile(t, filepath.Join(src, "Nested.nested.template.json"),
		`{"Resources": {"Inner": {"Type": "Custom::Y"}}}`)
	writeFile(t, filepath.Join(src, "asset.abc", "index.py"), "print('hi')")
	if err := os.Symlink("asset.abc", filepath.Join(src, "link")); err != nil {
		t.Fatal(err)
	}

	// A previous slipwork output is replaced, stale files included.
	dst := filepath.Join(t.TempDir(), "out")
	writeFile(t, filepath.Join(dst, MarkerFile), "")
	writeFile(t, filepath.Join(dst, "stale.txt"), "should be removed")

	r, err := StripAssembly(src, dst, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(r.Stripped) != 2 {
		t.Errorf("stripped = %v, want 2 (top-level + nested)", r.Stripped)
	}
	if _, err := os.Stat(filepath.Join(dst, "stale.txt")); !errors.Is(err, fs.ErrNotExist) {
		t.Error("dst should be replaced, stale file still there")
	}
	if b, _ := os.ReadFile(filepath.Join(dst, "asset.abc", "index.py")); string(b) != "print('hi')" {
		t.Error("asset not copied")
	}
	if l, err := os.Readlink(filepath.Join(dst, "link")); err != nil || l != "asset.abc" {
		t.Errorf("symlink not preserved: %q, %v", l, err)
	}
	out, _ := os.ReadFile(filepath.Join(dst, "Stack.template.json"))
	if !json.Valid(out) || !strings.Contains(string(out), "12345678901234567890") {
		t.Errorf("large number not preserved exactly:\n%s", out)
	}
	// The source assembly is untouched.
	orig, _ := os.ReadFile(filepath.Join(src, "Stack.template.json"))
	if !strings.Contains(string(orig), "Custom::X") {
		t.Error("source assembly was modified")
	}
}

func TestStripAssemblyBlocked(t *testing.T) {
	src := filepath.Join(t.TempDir(), "cdk.out")
	writeFile(t, filepath.Join(src, "manifest.json"), `{}`)
	writeFile(t, filepath.Join(src, "S.template.json"),
		`{"Resources": {"CR": {"Type": "Custom::X"}, "P": {"Type": "AWS::SSM::Parameter", "Properties": {"Value": {"Ref": "CR"}}}}}`)
	dst := filepath.Join(t.TempDir(), "out")
	_, err := StripAssembly(src, dst, nil)
	if !errors.Is(err, ErrBlocked) {
		t.Errorf("err = %v, want ErrBlocked", err)
	}
	assertNoOutput(t, dst)
}

// assertNoOutput fails if a failed StripAssembly left dst behind.
func assertNoOutput(t *testing.T, dst string) {
	t.Helper()
	if _, err := os.Stat(dst); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("undeployable output left behind at %s (stat err %v)", dst, err)
	}
}

func TestStripTemplateExportedOutputBlocks(t *testing.T) {
	tpl := parse(t, `{
		"Resources": {"CR": {"Type": "Custom::X"}},
		"Outputs": {"G": {"Value": {"Fn::GetAtt": ["CR", "G"]}, "Export": {"Name": "g"}}}
	}`)
	var r StripReport
	StripTemplate(tpl, "t.json", nil, &r)
	want := []Blocker{{"t.json", "Outputs.G", []string{"CR"}, exportedReason}}
	if !reflect.DeepEqual(r.Blockers, want) {
		t.Errorf("blockers = %v, want %v", r.Blockers, want)
	}
	if len(r.Dropped) != 0 {
		t.Errorf("exported output reported as dropped: %v", r.Dropped)
	}
}

func TestStripTemplateRecordsKept(t *testing.T) {
	tpl := parse(t, `{"Resources": {"Seed": {"Type": "Custom::AWS"}}}`)
	var r StripReport
	if StripTemplate(tpl, "t.json", map[string]bool{"Seed": true}, &r) {
		t.Error("only kept custom resources: template should be unchanged")
	}
	if want := []StrippedResource{{"t.json", "Seed", "Custom::AWS"}}; !reflect.DeepEqual(r.Kept, want) {
		t.Errorf("kept = %v, want %v", r.Kept, want)
	}
}

// nestedAssembly writes a parent stack whose nested stack has a custom
// resource behind Output G. parentUse is the parent's Resources/Outputs JSON
// that reads it; meta is the nested stack resource's Metadata.
func nestedAssembly(t *testing.T, src, parentExtra, meta string) {
	t.Helper()
	writeFile(t, filepath.Join(src, "manifest.json"), `{}`)
	writeFile(t, filepath.Join(src, "Parent.template.json"), `{
		"Resources": {"N": {"Type": "AWS::CloudFormation::Stack", "Metadata": `+meta+`}`+parentExtra)
	writeFile(t, filepath.Join(src, "Nested.nested.template.json"), `{
		"Resources": {"CR": {"Type": "Custom::X"}},
		"Outputs": {"G": {"Value": {"Fn::GetAtt": ["CR", "G"]}}}
	}`)
}

func TestStripAssemblyNestedOutputUsedByParentResourceBlocks(t *testing.T) {
	for name, meta := range map[string]string{
		"with asset path":    `{"aws:asset:path": "Nested.nested.template.json"}`,
		"without asset path": `{}`,
	} {
		t.Run(name, func(t *testing.T) {
			src := filepath.Join(t.TempDir(), "cdk.out")
			nestedAssembly(t, src, `,
				"Q": {"Type": "AWS::SSM::Parameter", "Properties": {"Value": {"Fn::GetAtt": ["N", "Outputs.G"]}}}
			}}`, meta)
			dst := filepath.Join(t.TempDir(), "out")
			r, err := StripAssembly(src, dst, nil)
			if !errors.Is(err, ErrBlocked) {
				t.Fatalf("err = %v, want ErrBlocked", err)
			}
			want := []Blocker{{Template: "Parent.template.json", LogicalID: "Q", Uses: []string{"N.Outputs.G"}}}
			if !reflect.DeepEqual(r.Blockers, want) {
				t.Errorf("blockers = %v, want %v", r.Blockers, want)
			}
			assertNoOutput(t, dst)
		})
	}
}

func TestStripAssemblyNestedOutputDropsParentOutput(t *testing.T) {
	src := filepath.Join(t.TempDir(), "cdk.out")
	nestedAssembly(t, src, `},
		"Outputs": {
			"Via":   {"Value": {"Fn::Sub": "${N.Outputs.G}!"}},
			"Other": {"Value": {"Fn::GetAtt": ["N", "Outputs.Other"]}}
		}}`, `{"aws:asset:path": "Nested.nested.template.json"}`)
	dst := filepath.Join(t.TempDir(), "out")
	r, err := StripAssembly(src, dst, nil)
	if err != nil {
		t.Fatal(err)
	}
	want := []DroppedOutput{{"Nested.nested.template.json", "G"}, {"Parent.template.json", "Via"}}
	if !reflect.DeepEqual(r.Dropped, want) {
		t.Errorf("dropped = %v, want %v", r.Dropped, want)
	}
	out, err := os.ReadFile(filepath.Join(dst, "Parent.template.json"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(out), `"Via"`) || !strings.Contains(string(out), `"Other"`) {
		t.Errorf("parent template should lose Via and keep Other:\n%s", out)
	}
}

func TestStripAssemblyNestedOutputExportedByParentBlocks(t *testing.T) {
	src := filepath.Join(t.TempDir(), "cdk.out")
	nestedAssembly(t, src, `},
		"Outputs": {"Via": {"Value": {"Fn::GetAtt": ["N", "Outputs.G"]}, "Export": {"Name": "via"}}}
	}`, `{"aws:asset:path": "Nested.nested.template.json"}`)
	dst := filepath.Join(t.TempDir(), "out")
	r, err := StripAssembly(src, dst, nil)
	if !errors.Is(err, ErrBlocked) {
		t.Fatalf("err = %v, want ErrBlocked", err)
	}
	want := []Blocker{{"Parent.template.json", "Outputs.Via", []string{"N.Outputs.G"}, exportedReason}}
	if !reflect.DeepEqual(r.Blockers, want) {
		t.Errorf("blockers = %v, want %v", r.Blockers, want)
	}
}

func TestStripAssemblySkipsAssetDirectories(t *testing.T) {
	src := filepath.Join(t.TempDir(), "cdk.out")
	newAssembly(t, src)
	fixture := filepath.Join("asset.abc", "fixtures", "x.template.json")
	writeFile(t, filepath.Join(src, fixture), `{"Resources": {"CR": {"Type": "Custom::X"}}}`)
	writeFile(t, filepath.Join(src, "asset.def", "bad.template.json"), `not json`)
	dst := filepath.Join(t.TempDir(), "out")
	r, err := StripAssembly(src, dst, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(r.Stripped) != 1 || r.Stripped[0].Template != "S.template.json" {
		t.Errorf("stripped = %v, want only S.template.json's CR", r.Stripped)
	}
	if b, _ := os.ReadFile(filepath.Join(dst, fixture)); !strings.Contains(string(b), "Custom::X") {
		t.Error("file inside an asset directory was modified")
	}
}

func TestStripAssemblyParseErrorRemovesOutput(t *testing.T) {
	src := filepath.Join(t.TempDir(), "cdk.out")
	newAssembly(t, src)
	writeFile(t, filepath.Join(src, "Z.template.json"), `not json`)
	dst := filepath.Join(t.TempDir(), "out")
	if _, err := StripAssembly(src, dst, nil); err == nil || !strings.Contains(err.Error(), "Z.template.json") {
		t.Fatalf("err = %v, want a parse error naming Z.template.json", err)
	}
	assertNoOutput(t, dst)
}

func TestStripAssemblyUnknownKeep(t *testing.T) {
	src := filepath.Join(t.TempDir(), "cdk.out")
	newAssembly(t, src)
	dst := filepath.Join(t.TempDir(), "out")
	_, err := StripAssembly(src, dst, []string{"CR", "Typo", "Typo"})
	if !errors.Is(err, ErrUnknownKeep) || !strings.HasSuffix(err.Error(), ": Typo") {
		t.Fatalf("err = %v, want ErrUnknownKeep naming Typo once", err)
	}
	assertNoOutput(t, dst)
}

func TestStripAssemblyKeepsHTMLCharacters(t *testing.T) {
	src := filepath.Join(t.TempDir(), "cdk.out")
	writeFile(t, filepath.Join(src, "manifest.json"), `{}`)
	writeFile(t, filepath.Join(src, "S.template.json"), `{"Resources": {
		"CR": {"Type": "Custom::X"},
		"F": {"Type": "AWS::Lambda::Function", "Properties": {"Code": {"ZipFile": "a < b && c > d"}}}
	}}`)
	dst := filepath.Join(t.TempDir(), "out")
	if _, err := StripAssembly(src, dst, nil); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(filepath.Join(dst, "S.template.json")); !strings.Contains(string(b), "a < b && c > d") {
		t.Errorf("HTML characters escaped:\n%s", b)
	}
}

func TestStripAssemblyEscapingSymlinkKeepsTarget(t *testing.T) {
	root := t.TempDir()
	writeFile(t, filepath.Join(root, "shared", "data.txt"), "shared")
	src := filepath.Join(root, "cdk.out")
	newAssembly(t, src)
	if err := os.Symlink(filepath.Join("..", "shared"), filepath.Join(src, "shared")); err != nil {
		t.Fatal(err)
	}
	dst := filepath.Join(t.TempDir(), "elsewhere", "out")
	if _, err := StripAssembly(src, dst, nil); err != nil {
		t.Fatal(err)
	}
	if b, err := os.ReadFile(filepath.Join(dst, "shared", "data.txt")); err != nil || string(b) != "shared" {
		t.Errorf("escaping symlink no longer reaches its target: %q, %v", b, err)
	}
}

func TestStripAssemblyPreservesModesDespiteUmask(t *testing.T) {
	src := filepath.Join(t.TempDir(), "cdk.out")
	newAssembly(t, src)
	exe := filepath.Join(src, "asset.abc", "run.sh")
	writeFile(t, exe, "#!/bin/sh\n")
	if err := os.Chmod(exe, 0o777); err != nil {
		t.Fatal(err)
	}
	dst := filepath.Join(t.TempDir(), "out")
	if _, err := StripAssembly(src, dst, nil); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(filepath.Join(dst, "asset.abc", "run.sh"))
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o777 {
		t.Errorf("mode = %v, want 0777 (the umask must not apply)", info.Mode().Perm())
	}
}

func TestStripAssemblySymlinkedTemplate(t *testing.T) {
	root := t.TempDir()
	target := filepath.Join(root, "real.template.json")
	writeFile(t, target, `{"Resources": {"CR": {"Type": "Custom::X"}}}`)
	if err := os.Chmod(target, 0o640); err != nil {
		t.Fatal(err)
	}
	src := filepath.Join(root, "cdk.out")
	writeFile(t, filepath.Join(src, "manifest.json"), `{}`)
	if err := os.Symlink(target, filepath.Join(src, "S.template.json")); err != nil {
		t.Fatal(err)
	}

	dst := filepath.Join(root, "out")
	r, err := StripAssembly(src, dst, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(r.Stripped) != 1 {
		t.Errorf("stripped = %v, want the symlinked template's custom resource", r.Stripped)
	}
	info, err := os.Lstat(filepath.Join(dst, "S.template.json"))
	if err != nil {
		t.Fatal(err)
	}
	if !info.Mode().IsRegular() {
		t.Errorf("output template is %v, want a regular file replacing the symlink", info.Mode())
	}
	if info.Mode().Perm() != 0o640 {
		t.Errorf("mode = %v, want the original 0640", info.Mode().Perm())
	}
	// The file the symlink pointed to is untouched.
	if b, _ := os.ReadFile(target); !strings.Contains(string(b), "Custom::X") {
		t.Error("symlink target was modified")
	}
}

// newAssembly writes a minimal cloud assembly with one custom resource.
func newAssembly(t *testing.T, dir string) {
	t.Helper()
	writeFile(t, filepath.Join(dir, "manifest.json"), `{}`)
	writeFile(t, filepath.Join(dir, "S.template.json"), `{"Resources": {"CR": {"Type": "Custom::X"}}}`)
}

func TestStripAssemblyDestinationSafety(t *testing.T) {
	tests := []struct {
		name    string
		dst     func(root, src string) string // returns the destination to use
		wantErr string                        // substring; empty means success
	}{
		{"same as source", func(_, src string) string { return src }, "is the source assembly"},
		{"same as source via ..", func(_, src string) string { return filepath.Join(src, "x", "..") }, "is the source assembly"},
		{"inside source", func(_, src string) string { return filepath.Join(src, "emu") }, "inside the source"},
		{"contains source", func(root, _ string) string { return root }, "contains the source"},
		{"symlink to source", func(root, src string) string {
			link := filepath.Join(root, "link")
			if err := os.Symlink(src, link); err != nil {
				t.Fatal(err)
			}
			return link
		}, "is the source assembly"},
		{"non-empty foreign dir", func(root, _ string) string {
			dir := filepath.Join(root, "important")
			writeFile(t, filepath.Join(dir, "notes.txt"), "precious")
			return dir
		}, "was not created by slipwork"},
		{"existing file", func(root, _ string) string {
			f := filepath.Join(root, "file")
			writeFile(t, f, "x")
			return f
		}, "not a directory"},
		{"new path", func(root, _ string) string { return filepath.Join(root, "out", "nested") }, ""},
		{"empty dir", func(root, _ string) string {
			dir := filepath.Join(root, "empty")
			if err := os.Mkdir(dir, 0o755); err != nil {
				t.Fatal(err)
			}
			return dir
		}, ""},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			root := t.TempDir()
			src := filepath.Join(root, "cdk.out")
			newAssembly(t, src)
			dst := tc.dst(root, src)

			_, err := StripAssembly(src, dst, nil)

			if tc.wantErr == "" {
				if err != nil {
					t.Fatalf("unexpected error: %v", err)
				}
				if _, err := os.Stat(filepath.Join(dst, MarkerFile)); err != nil {
					t.Errorf("output has no %s: %v", MarkerFile, err)
				}
			} else if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
				t.Fatalf("err = %v, want it to contain %q", err, tc.wantErr)
			}
			// Whatever happened, the source and unrelated files survive.
			if _, err := os.Stat(filepath.Join(src, "S.template.json")); err != nil {
				t.Errorf("source assembly damaged: %v", err)
			}
			if b, err := os.ReadFile(filepath.Join(root, "important", "notes.txt")); err == nil && string(b) != "precious" {
				t.Error("unrelated file changed")
			}
		})
	}
}

func TestStripAssemblyRejectsNonAssembly(t *testing.T) {
	if _, err := StripAssembly(t.TempDir(), filepath.Join(t.TempDir(), "out"), nil); err == nil {
		t.Error("expected error for directory without manifest.json")
	}
}

func TestFileWithin(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "src")
	if err := os.MkdirAll(filepath.Join(dir, "sub"), 0o750); err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		path         string
		same, inside bool
	}{
		{dir, true, false},
		{filepath.Join(dir, "sub"), false, true},
		{filepath.Join(dir, "sub", "missing", "deeper"), false, true},
		{filepath.Join(root, "other"), false, false},
		{root, false, false},
	}
	for _, tt := range tests {
		if same, inside := fileWithin(dir, tt.path); same != tt.same || inside != tt.inside {
			t.Errorf("fileWithin(src, %s) = %v, %v; want %v, %v", tt.path, same, inside, tt.same, tt.inside)
		}
	}
}
