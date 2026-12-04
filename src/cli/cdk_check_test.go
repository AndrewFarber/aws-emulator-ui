package main

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
)

// sampleAssembly is examples/python-cdk's synthesized template, copied here
// because cdk.out isn't committed.
const sampleAssembly = "testdata/sample.out"

// The Phase 4 check: the report for the sample app names the custom
// resources, which `just e2e emulator` shows failing, and nothing it can't
// back with the release's own source.
func TestCdkCheckReportsTheSamplesCustomResources(t *testing.T) {
	t.Setenv("HOME", t.TempDir()) // no instances: the newest catalogued release is assumed
	t.Setenv(instanceEnv, "")

	code, out := runCLIOutput(t, "cdk", "check", sampleAssembly)

	if code != exitUnsupported {
		t.Errorf("exit %d, want %d: the release doesn't cover custom resources", code, exitUnsupported)
	}
	for _, want := range []string{
		"(assumed): no instance is running",
		"Custom resources (4), partial",
		"SampleStack/Greeting/Default",
		"Custom::CDKBucketDeployment",
		"Custom::AWS",
		"`slipwork cdk strip` removes them",
		"22 resources:",
	} {
		if !strings.Contains(out, want) {
			t.Errorf("output lacks %q:\n%s", want, out)
		}
	}
	if strings.Contains(out, "Not created") {
		t.Errorf("the release creates every type the sample declares, but the report says otherwise:\n%s", out)
	}
}

func TestCdkCheckJSON(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	t.Setenv(instanceEnv, "")

	_, out := runCLIOutput(t, "cdk", "check", "--json", sampleAssembly)

	var report CheckReport
	if err := json.Unmarshal([]byte(out), &report); err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
	if report.ReleaseBasis != instance.Assumed || report.Instance != "" || len(report.Resources) != 22 {
		t.Errorf("report = %+v", report)
	}
	first := report.Resources[0].Coverage
	if first.Level == catalog.Works {
		t.Errorf("first resource = %+v, want the least covered first", first)
	}
}

func TestCdkCheckOfAStrippedAssembly(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	t.Setenv(instanceEnv, "")
	stripped := filepath.Join(t.TempDir(), "stripped")
	if code, _ := runCLIOutput(t, "cdk", "strip", sampleAssembly, stripped); code != exitOK {
		t.Fatalf("strip: exit %d", code)
	}

	_, out := runCLIOutput(t, "cdk", "check", stripped)

	if strings.Contains(out, "Custom resources") {
		t.Errorf("a stripped assembly still reports custom resources:\n%s", out)
	}
}

func TestCdkCheckRefusesAFolderWithoutTemplates(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	t.Setenv(instanceEnv, "")

	code, _ := runCLIOutput(t, "cdk", "check", t.TempDir())

	if code != exitError {
		t.Errorf("exit %d, want %d", code, exitError)
	}
}
