package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/AndrewFarber/slipwork/src/engine/drivers/awsemulator"
)

// lockedBuffer is a bytes.Buffer that `slipwork start` can write while the
// test reads it.
type lockedBuffer struct {
	mu     sync.Mutex
	buffer bytes.Buffer
}

func (b *lockedBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buffer.Write(p)
}

func (b *lockedBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buffer.String()
}

func sparePort(t *testing.T) int {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := listener.Addr().(*net.TCPAddr).Port
	_ = listener.Close()
	return port
}

// runCLIOutput runs the CLI and returns its exit code and stdout.
func runCLIOutput(t *testing.T, args ...string) (int, string) {
	t.Helper()
	root := newRootCmd()
	var stdout, stderr bytes.Buffer
	root.SetOut(&stdout)
	root.SetErr(&stderr)
	root.SetArgs(args)
	code := run(root)
	if code != exitOK && code != exitUnsupported {
		t.Logf("slipwork %s: exit %d\n%s", strings.Join(args, " "), code, stderr.String())
	}
	return code, stdout.String()
}

// The Phase 1 check for step 6: the CLI's commands against a real emulator.
func TestCommandsAgainstARealInstance(t *testing.T) {
	if testing.Short() {
		t.Skip("starts a real emulator")
	}
	if awsemulator.FindBinary() == "" {
		t.Skip("aws-emulator is not on PATH")
	}
	t.Setenv("HOME", t.TempDir())
	t.Setenv(instanceEnv, "")
	port := strconv.Itoa(sparePort(t))

	// slipwork start, in the background, until the test cancels it.
	ctx, cancel := context.WithCancel(context.Background())
	start := newRootCmd()
	var startOut, startMessages lockedBuffer
	start.SetOut(&startOut)
	start.SetErr(&startMessages)
	start.SetArgs([]string{"start", "--port", port})
	started := make(chan error, 1)
	go func() { started <- start.ExecuteContext(ctx) }()
	t.Cleanup(cancel)

	deadline := time.Now().Add(60 * time.Second)
	for !strings.Contains(startMessages.String(), "is ready") {
		if time.Now().After(deadline) {
			t.Fatalf("start never reported ready:\n%s", startMessages.String())
		}
		time.Sleep(100 * time.Millisecond)
	}

	code, listed := runCLIOutput(t, "instances", "--json")
	if code != exitOK || !strings.Contains(listed, `"id": "aws-emulator:`+port+`"`) {
		t.Errorf("instances --json = exit %d\n%s", code, listed)
	}

	if code, _ := runCLIOutput(t, "call", "s3", "CreateBucket", `{"Bucket":"cli-test"}`); code != exitOK {
		t.Fatalf("CreateBucket: exit %d", code)
	}

	code, result := runCLIOutput(t, "call", "--json", "--instance", port, "s3", "ListBuckets")
	var decoded struct {
		Output struct {
			Buckets []struct{ Name string }
		}
		DurationMS *int64 `json:"durationMs"`
	}
	if err := json.Unmarshal([]byte(result), &decoded); err != nil || code != exitOK {
		t.Fatalf("call --json ListBuckets: exit %d, %v\n%s", code, err, result)
	}
	if len(decoded.Output.Buckets) != 1 || decoded.Output.Buckets[0].Name != "cli-test" || decoded.DurationMS == nil {
		t.Errorf("ListBuckets result = %+v, want cli-test and a duration", decoded)
	}

	if code, _ := runCLIOutput(t, "call", "s3", "CreateBucketMetadataTableConfiguration", `{"Bucket":"cli-test","MetadataTableConfiguration":{"S3TablesDestination":{"TableBucketArn":"arn:aws:s3tables:us-east-1:000000000000:bucket/metadata","TableName":"metadata"}}}`); code != exitUnsupported {
		t.Errorf("a stub operation: exit %d, want %d", code, exitUnsupported)
	}

	code, services := runCLIOutput(t, "services")
	if code != exitOK || !strings.Contains(services, "aws-emulator@") || !regexp.MustCompile(`s3 .* 115 `).MatchString(services) {
		t.Errorf("services = exit %d\n%s", code, services)
	}
	code, operations := runCLIOutput(t, "describe", "s3")
	if code != exitOK || !regexp.MustCompile(`CreateBucketMetadataTableConfiguration +none`).MatchString(operations) {
		t.Errorf("describe s3 = exit %d\n%s", code, operations)
	}
	code, operation := runCLIOutput(t, "describe", "s3", "PutBucketCors")
	if code != exitOK || !strings.Contains(operation, "Level:") || !regexp.MustCompile(`Bucket +string +uri +required`).MatchString(operation) {
		t.Errorf("describe s3 PutBucketCors = exit %d\n%s", code, operation)
	}
	if code, _ := runCLIOutput(t, "describe", "s3", "Nope"); code != exitUsage {
		t.Errorf("describe an unknown operation: exit %d, want %d", code, exitUsage)
	}
	if code, _ := runCLIOutput(t, "describe", "nothing"); code != exitUsage {
		t.Errorf("describe an unknown service: exit %d, want %d", code, exitUsage)
	}

	cancel()
	select {
	case err := <-started:
		if err != nil {
			t.Errorf("start returned %v after Ctrl-C, want nil", err)
		}
	case <-time.After(30 * time.Second):
		t.Fatal("start didn't return after it was canceled")
	}
	if !strings.Contains(startMessages.String(), "stopped aws-emulator:"+port) {
		t.Errorf("start didn't report stopping:\n%s", startMessages.String())
	}
	if !strings.Contains(startOut.String(), "--telemetry off") {
		t.Errorf("the instance's log doesn't show telemetry off:\n%s", startOut.String())
	}
}
