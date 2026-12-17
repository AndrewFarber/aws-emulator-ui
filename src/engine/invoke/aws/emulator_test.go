package aws

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"net"
	"os"
	"path/filepath"
	"strconv"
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
			Operation: "CreateBucketMetadataTableConfiguration",
			Input:     json.RawMessage(`{"Bucket":"demo","MetadataTableConfiguration":{"S3TablesDestination":{"TableBucketArn":"arn:aws:s3tables:us-east-1:000000000000:bucket/metadata","TableName":"metadata"}}}`),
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
		if len(observed) != 1 || observed[0].Operation != "CreateBucketMetadataTableConfiguration" {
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

	t.Run("every operation the catalog calls none answers 501", func(t *testing.T) {
		store := catalog.NewStore(map[instance.Product]fs.FS{awsemulator.Product: awsemulator.Catalogs()})
		status := store.Resolve(started.Status(context.Background()))
		description, err := store.DescribeService(status, "s3", nil)
		if err != nil {
			t.Fatalf("the instance's release %s has no S3 catalog: %v", status.Release, err)
		}

		// Inputs with the members the SDK requires before it sends anything.
		inputs := map[string]string{
			"CreateBucketMetadataTableConfiguration": `{"Bucket":"demo","MetadataTableConfiguration":{"S3TablesDestination":{
				"TableBucketArn":"arn:aws:s3tables:us-east-1:000000000000:bucket/tables","TableName":"journal"}}}`,
		}
		checked := 0
		for _, operation := range description.Operations {
			if operation.Coverage.Level != catalog.None {
				continue
			}
			_, err := caller.Call(context.Background(), invoke.Call{
				Instance:  callee,
				Service:   "s3",
				Operation: operation.Name,
				Input:     json.RawMessage(cmp.Or(inputs[operation.Name], `{"Bucket":"demo"}`)),
			})
			if errors.Is(err, invoke.ErrStreaming) {
				continue // a JSON call can't send it at all
			}
			var instanceErr *invoke.InstanceError
			if !errors.As(err, &instanceErr) || !instanceErr.Unsupported() {
				t.Errorf("%s: err = %v, want 501", operation.Name, err)
			}
			checked++
		}
		if checked == 0 {
			t.Error("checked no operations")
		}
	})

	t.Run("a union goes in and comes back by member name", func(t *testing.T) {
		call(t, caller, callee, "PutBucketAnalyticsConfiguration", `{"Bucket":"demo","Id":"logs",
			"AnalyticsConfiguration":{"Id":"logs","Filter":{"Prefix":"logs/"},"StorageClassAnalysis":{}}}`)

		got := call(t, caller, callee, "GetBucketAnalyticsConfiguration", `{"Bucket":"demo","Id":"logs"}`)

		configuration, _ := got["AnalyticsConfiguration"].(map[string]any)
		filter, _ := configuration["Filter"].(map[string]any)
		if filter["Prefix"] != "logs/" {
			t.Errorf("GetBucketAnalyticsConfiguration = %v, want Filter {\"Prefix\": \"logs/\"}", got)
		}
	})

	// Phase 5's check: a second service, over another wire protocol (SQS
	// speaks JSON, S3 XML), through the same generic call.
	t.Run("SQS goes through the same generic call", func(t *testing.T) {
		sqs := func(operation, input string) map[string]any {
			t.Helper()
			result, err := caller.Call(context.Background(), invoke.Call{
				Instance: callee, Service: "sqs", Operation: operation, Input: json.RawMessage(input),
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

		created := sqs("CreateQueue", `{"QueueName":"generic","Attributes":{"VisibilityTimeout":"5"}}`)
		url, _ := created["QueueUrl"].(string)
		if !strings.HasSuffix(url, "/generic") {
			t.Fatalf("CreateQueue = %v, want the queue's URL", created)
		}
		queue := `"QueueUrl":` + strconv.Quote(url)

		sqs("SendMessage", `{`+queue+`,"MessageBody":"hello","MessageAttributes":{"team":{"DataType":"String","StringValue":"x"}}}`)
		received := sqs("ReceiveMessage", `{`+queue+`,"MaxNumberOfMessages":10,"MessageAttributeNames":["All"]}`)
		messages, _ := received["Messages"].([]any)
		if len(messages) != 1 {
			t.Fatalf("ReceiveMessage = %v, want the one message", received)
		}
		message := messages[0].(map[string]any)
		attributes, _ := message["MessageAttributes"].(map[string]any)
		team, _ := attributes["team"].(map[string]any)
		if message["Body"] != "hello" || team["StringValue"] != "x" {
			t.Errorf("message = %v, want body hello and attribute team=x", message)
		}

		handle, _ := message["ReceiptHandle"].(string)
		sqs("DeleteMessage", `{`+queue+`,"ReceiptHandle":`+strconv.Quote(handle)+`}`)
		counts := sqs("GetQueueAttributes", `{`+queue+`,"AttributeNames":["All"]}`)
		values, _ := counts["Attributes"].(map[string]any)
		if values["ApproximateNumberOfMessages"] != "0" || values["ApproximateNumberOfMessagesNotVisible"] != "0" || values["VisibilityTimeout"] != "5" {
			t.Errorf("attributes after delete = %v, want an empty queue with VisibilityTimeout 5", values)
		}

		sqs("PurgeQueue", `{`+queue+`}`)
		sqs("DeleteQueue", `{`+queue+`}`)
		listed := sqs("ListQueues", `{}`)
		if urls, _ := listed["QueueUrls"].([]any); len(urls) != 0 {
			t.Errorf("ListQueues after DeleteQueue = %v", listed)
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
