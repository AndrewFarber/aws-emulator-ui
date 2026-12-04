package aws

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"slices"
	"testing"
	"time"

	awssdk "github.com/aws/aws-sdk-go-v2/aws"
	awsmiddleware "github.com/aws/aws-sdk-go-v2/aws/middleware"
	"github.com/aws/aws-sdk-go-v2/service/cloudfrontkeyvaluestore"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"

	"github.com/AndrewFarber/slipwork/src/engine/invoke"
)

// testClient is an S3 client that never connects; these tests only look at
// its methods.
func testClient() reflect.Value {
	return reflect.ValueOf(newS3Client(awssdk.Config{Region: "us-east-1"}))
}

func TestOperationMethodFindsOperations(t *testing.T) {
	for _, operation := range []string{"ListBuckets", "CreateBucket", "PutBucketVersioning"} {
		if _, err := operationMethod(testClient(), operation); err != nil {
			t.Errorf("operationMethod(%s): %v", operation, err)
		}
	}
}

func TestOperationMethodRefusesMethodsThatAreNotOperations(t *testing.T) {
	for _, name := range []string{"Options", "NoSuchOperation", "listBuckets"} {
		if _, err := operationMethod(testClient(), name); !errors.Is(err, invoke.ErrUnknownOperation) {
			t.Errorf("operationMethod(%s) = %v, want ErrUnknownOperation", name, err)
		}
	}
}

func TestOperationMethodRefusesStreamingOperations(t *testing.T) {
	// PutObject streams its input body, GetObject its output body, and
	// SelectObjectContent returns an event stream.
	for _, operation := range []string{"PutObject", "GetObject", "SelectObjectContent"} {
		if _, err := operationMethod(testClient(), operation); !errors.Is(err, invoke.ErrStreaming) {
			t.Errorf("operationMethod(%s) = %v, want ErrStreaming", operation, err)
		}
	}
}

func TestDecodeInputRefusesUnknownMembers(t *testing.T) {
	var input s3.CreateBucketInput
	err := decodeInput(json.RawMessage(`{"Bucket":"demo","Colour":"blue"}`), &input)
	if !errors.Is(err, invoke.ErrInvalidInput) {
		t.Errorf("err = %v, want ErrInvalidInput", err)
	}
}

func TestDecodeInputOfEmptyInputLeavesTheStructEmpty(t *testing.T) {
	var input s3.ListBucketsInput
	for _, raw := range []string{"", "null", "  "} {
		if err := decodeInput(json.RawMessage(raw), &input); err != nil {
			t.Errorf("decodeInput(%q): %v", raw, err)
		}
	}
}

func TestDecodeInputReadsTimestampsAndBlobs(t *testing.T) {
	var input struct {
		RetainUntil *time.Time
		Data        []byte
	}
	raw := json.RawMessage(`{"RetainUntil":"2026-12-31T00:00:00Z","Data":"aGVsbG8="}`)

	if err := decodeInput(raw, &input); err != nil {
		t.Fatal(err)
	}
	want := time.Date(2026, 12, 31, 0, 0, 0, 0, time.UTC)
	if input.RetainUntil == nil || !input.RetainUntil.Equal(want) {
		t.Errorf("RetainUntil = %v, want %v", input.RetainUntil, want)
	}
	if string(input.Data) != "hello" {
		t.Errorf("Data = %q, want hello (base64 decoded)", input.Data)
	}
}

func TestEncodeOutputKeepsMembersAndTheRequestID(t *testing.T) {
	created := time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC)
	output := &s3.ListBucketsOutput{
		Buckets: []types.Bucket{{Name: awssdk.String("demo"), CreationDate: &created}},
	}
	awsmiddleware.SetRequestIDMetadata(&output.ResultMetadata, "req-1")

	encoded, requestID, err := encodeOutput(reflect.ValueOf(output))
	if err != nil {
		t.Fatal(err)
	}

	if requestID != "req-1" {
		t.Errorf("request ID = %q, want req-1", requestID)
	}
	var decoded map[string]any
	if err := json.Unmarshal(encoded, &decoded); err != nil {
		t.Fatal(err)
	}
	if _, found := decoded["ResultMetadata"]; found {
		t.Error("output includes the SDK's ResultMetadata")
	}
	buckets := decoded["Buckets"].([]any)
	bucket := buckets[0].(map[string]any)
	if bucket["Name"] != "demo" || bucket["CreationDate"] != "2026-12-04T10:00:00Z" {
		t.Errorf("bucket = %v, want demo created 2026-12-04T10:00:00Z", bucket)
	}
}

func TestServicesListsTheClientsByName(t *testing.T) {
	services := NewInvoker().Services()
	if len(services) != len(clients) || !slices.IsSorted(services) {
		t.Errorf("Services = %v, want every client's service, sorted", services)
	}
}

func TestKeyValueStoreClientCallsTheInstanceHost(t *testing.T) {
	endpoint := "https://127.0.0.1:9297"
	client := newKeyValueStoreClient(awssdk.Config{Region: "us-east-1", BaseEndpoint: awssdk.String(endpoint)})

	resolved, err := client.Options().EndpointResolverV2.ResolveEndpoint(context.Background(), cloudfrontkeyvaluestore.EndpointParameters{
		KvsARN:   awssdk.String("arn:aws:cloudfront::000000000000:key-value-store/abc"),
		Endpoint: awssdk.String(endpoint),
	})
	if err != nil {
		t.Fatal(err)
	}

	if resolved.URI.Scheme != "https" || resolved.URI.Host != "127.0.0.1:9297" {
		t.Errorf("endpoint = %s, want the instance's own host, without the account in front", resolved.URI.String())
	}
	if !slices.Equal(client.Options().AuthSchemePreference, []string{"sigv4"}) {
		t.Errorf("AuthSchemePreference = %v, want sigv4, which the emulator verifies", client.Options().AuthSchemePreference)
	}
}
