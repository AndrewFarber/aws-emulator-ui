package aws

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	"github.com/AndrewFarber/slipwork/src/engine/drivers/awsemulator"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/invoke"
)

// healthyTimeout bounds the wait for a fresh emulator to answer.
const healthyTimeout = 60 * time.Second

// startInstance runs a real, throwaway AWS Emulator on a spare port, with a
// temporary home so it never touches ~/.aws/emulator, and waits until it
// answers. It skips the test when aws-emulator isn't installed.
func startInstance(t *testing.T) (*instance.Registry, instance.Instance) {
	t.Helper()
	if testing.Short() {
		t.Skip("starts a real emulator")
	}
	if awsemulator.FindBinary() == "" {
		t.Skip("aws-emulator is not on PATH")
	}
	t.Setenv("HOME", t.TempDir())

	registry := instance.NewRegistry(awsemulator.NewDriver(""))
	ctx := context.Background()
	started, err := registry.Start(ctx, awsemulator.Product, instance.Spec{Port: sparePort(t)})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := registry.Shutdown(context.Background()); err != nil {
			t.Errorf("shut down the emulator: %v", err)
		}
	})

	deadline := time.Now().Add(healthyTimeout)
	for time.Now().Before(deadline) {
		if started.Status(ctx).Healthy {
			return registry, started
		}
		time.Sleep(250 * time.Millisecond)
	}
	t.Fatalf("the emulator never answered: %+v", started.Status(ctx))
	return nil, nil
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

// call sends one S3 operation and fails the test on an error.
func call(t *testing.T, caller *invoke.Caller, callee instance.ID, operation, input string) map[string]any {
	t.Helper()
	result, err := caller.Call(context.Background(), invoke.Call{
		Instance:  callee,
		Service:   "s3",
		Operation: operation,
		Input:     json.RawMessage(input),
	})
	if err != nil {
		t.Fatalf("%s: %v", operation, err)
	}
	var output map[string]any
	if err := json.Unmarshal(result.Output, &output); err != nil {
		t.Fatalf("%s output %s: %v", operation, result.Output, err)
	}
	return output
}

// The Phase 1 check for step 4: generic calls against a real emulator.
func TestGenericCallsAgainstARealInstance(t *testing.T) {
	registry, started := startInstance(t)
	observations := catalog.NewObservations()
	caller := invoke.NewCaller(registry, observations, NewInvoker())
	callee := started.ID()

	call(t, caller, callee, "CreateBucket", `{"Bucket":"demo"}`)

	listed := call(t, caller, callee, "ListBuckets", ``)
	buckets, _ := listed["Buckets"].([]any)
	if len(buckets) != 1 || buckets[0].(map[string]any)["Name"] != "demo" {
		t.Errorf("ListBuckets = %v, want the demo bucket", listed)
	}

	call(t, caller, callee, "PutBucketVersioning", `{"Bucket":"demo","VersioningConfiguration":{"Status":"Enabled"}}`)
	versioning := call(t, caller, callee, "GetBucketVersioning", `{"Bucket":"demo"}`)
	if versioning["Status"] != "Enabled" {
		t.Errorf("GetBucketVersioning = %v, want Status Enabled", versioning)
	}

	t.Run("a stub answers 501 and is observed under the release", func(t *testing.T) {
		_, err := caller.Call(context.Background(), invoke.Call{
			Instance:  callee,
			Service:   "s3",
			Operation: "GetBucketMetadataTableConfiguration",
			Input:     json.RawMessage(`{"Bucket":"demo"}`),
		})
		var instanceErr *invoke.InstanceError
		if !errors.As(err, &instanceErr) || !instanceErr.Unsupported() {
			t.Fatalf("err = %v, want a 501 InstanceError", err)
		}
		release := started.Release()
		if release.Version == "" {
			t.Fatal("a managed instance has no known release")
		}
		observed := observations.List(release.String())
		if len(observed) != 1 || observed[0].Operation != "GetBucketMetadataTableConfiguration" {
			t.Errorf("observations under %s = %+v, want the stub", release, observed)
		}
	})

	t.Run("an instance error keeps its status and code", func(t *testing.T) {
		_, err := caller.Call(context.Background(), invoke.Call{
			Instance:  callee,
			Service:   "s3",
			Operation: "GetBucketVersioning",
			Input:     json.RawMessage(`{"Bucket":"no-such-bucket"}`),
		})
		var instanceErr *invoke.InstanceError
		if !errors.As(err, &instanceErr) || instanceErr.Status != 404 || instanceErr.Code != "NoSuchBucket" {
			t.Errorf("err = %v, want 404 NoSuchBucket", err)
		}
	})

	t.Run("files upload and download", func(t *testing.T) {
		folder := t.TempDir()
		source := filepath.Join(folder, "hello.txt")
		if err := os.WriteFile(source, []byte("hello from slipwork"), 0o600); err != nil {
			t.Fatal(err)
		}
		conn, err := started.Conn(context.Background())
		if err != nil {
			t.Fatal(err)
		}

		upload := Transfer{Bucket: "demo", Key: "greetings/hello.txt", Path: source, ContentType: "text/plain"}
		if err := Upload(context.Background(), conn, upload); err != nil {
			t.Fatal(err)
		}
		destination := filepath.Join(folder, "downloaded.txt")
		size, err := Download(context.Background(), conn, Transfer{Bucket: "demo", Key: "greetings/hello.txt", Path: destination})
		if err != nil {
			t.Fatal(err)
		}

		downloaded, err := os.ReadFile(destination)
		if err != nil {
			t.Fatal(err)
		}
		if string(downloaded) != "hello from slipwork" || size != int64(len(downloaded)) {
			t.Errorf("downloaded %q (%d bytes), want the uploaded text", downloaded, size)
		}
		leftovers, _ := filepath.Glob(filepath.Join(folder, ".slipwork-download-*"))
		if len(leftovers) != 0 {
			t.Errorf("temporary files left behind: %v", leftovers)
		}
	})

	t.Run("a failed download leaves no file", func(t *testing.T) {
		conn, err := started.Conn(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		folder := t.TempDir()
		destination := filepath.Join(folder, "missing.txt")

		_, err = Download(context.Background(), conn, Transfer{Bucket: "demo", Key: "no/such/key", Path: destination})

		var instanceErr *invoke.InstanceError
		if !errors.As(err, &instanceErr) || instanceErr.Status != 404 {
			t.Errorf("err = %v, want a 404 InstanceError", err)
		}
		entries, _ := os.ReadDir(folder)
		if len(entries) != 0 {
			t.Errorf("files after a failed download: %v", entries)
		}
	})

	t.Run("a directory can't be uploaded", func(t *testing.T) {
		conn, err := started.Conn(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		err = Upload(context.Background(), conn, Transfer{Bucket: "demo", Key: "folder", Path: t.TempDir()})
		if !errors.Is(err, invoke.ErrInvalidInput) || !strings.Contains(err.Error(), "not a regular file") {
			t.Errorf("err = %v, want ErrInvalidInput for a directory", err)
		}
	})
}
