package aws

import (
	"encoding/json"
	"errors"
	"io"
	"reflect"
	"strings"
	"testing"

	awssdk "github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/cognitoidentityprovider"
	cognitodocument "github.com/aws/aws-sdk-go-v2/service/cognitoidentityprovider/document"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"
	"github.com/aws/aws-sdk-go-v2/service/ssm"
	ssmtypes "github.com/aws/aws-sdk-go-v2/service/ssm/types"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	"github.com/AndrewFarber/slipwork/src/engine/invoke"
	"github.com/AndrewFarber/slipwork/src/engine/model"
)

func TestDecodeInputReadsAUnionByMemberName(t *testing.T) {
	var input s3.PutBucketAnalyticsConfigurationInput
	raw := json.RawMessage(`{"Bucket":"demo","Id":"a","AnalyticsConfiguration":{"Id":"a","Filter":{"Prefix":"logs/"},"StorageClassAnalysis":{}}}`)

	if err := decodeInput(raw, &input); err != nil {
		t.Fatal(err)
	}

	if awssdk.ToString(input.Bucket) != "demo" {
		t.Errorf("Bucket = %q", awssdk.ToString(input.Bucket))
	}
	prefix, ok := input.AnalyticsConfiguration.Filter.(*types.AnalyticsFilterMemberPrefix)
	if !ok || prefix.Value != "logs/" {
		t.Errorf("Filter = %#v, want the Prefix member logs/", input.AnalyticsConfiguration.Filter)
	}
}

func TestDecodeInputReadsAUnionHoldingAStructure(t *testing.T) {
	var input s3.PutBucketMetricsConfigurationInput
	raw := json.RawMessage(`{"Bucket":"demo","Id":"m","MetricsConfiguration":{"Id":"m",
		"Filter":{"And":{"Prefix":"a/","Tags":[{"Key":"team","Value":"x"}]}}}}`)

	if err := decodeInput(raw, &input); err != nil {
		t.Fatal(err)
	}

	and, ok := input.MetricsConfiguration.Filter.(*types.MetricsFilterMemberAnd)
	if !ok {
		t.Fatalf("Filter = %#v, want the And member", input.MetricsConfiguration.Filter)
	}
	if awssdk.ToString(and.Value.Prefix) != "a/" || len(and.Value.Tags) != 1 || awssdk.ToString(and.Value.Tags[0].Key) != "team" {
		t.Errorf("And = %+v", and.Value)
	}
}

func TestDecodeInputRefusesABadUnion(t *testing.T) {
	tests := map[string]struct {
		filter string
		says   string
	}{
		"unknown member":  {`{"Suffix":"x"}`, `unknown member "Suffix"`},
		"two members":     {`{"Prefix":"a","Tag":{"Key":"k","Value":"v"}}`, "exactly one member"},
		"no members":      {`{}`, "exactly one member"},
		"wrong JSON type": {`"logs/"`, "AnalyticsConfiguration.Filter"},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			var input s3.PutBucketAnalyticsConfigurationInput
			raw := json.RawMessage(`{"AnalyticsConfiguration":{"Filter":` + test.filter + `}}`)

			err := decodeInput(raw, &input)

			if !errors.Is(err, invoke.ErrInvalidInput) || !strings.Contains(err.Error(), test.says) {
				t.Errorf("err = %v, want ErrInvalidInput saying %q", err, test.says)
			}
		})
	}
}

func TestDecodeInputRefusesUnknownMembersBesideAUnion(t *testing.T) {
	var input s3.PutBucketAnalyticsConfigurationInput
	raw := json.RawMessage(`{"AnalyticsConfiguration":{"Colour":"blue"}}`)

	err := decodeInput(raw, &input)

	if !errors.Is(err, invoke.ErrInvalidInput) || !strings.Contains(err.Error(), `"Colour"`) {
		t.Errorf("err = %v, want ErrInvalidInput naming Colour", err)
	}
}

func TestEncodeOutputWritesAUnionByMemberName(t *testing.T) {
	output := &s3.GetBucketAnalyticsConfigurationOutput{
		AnalyticsConfiguration: &types.AnalyticsConfiguration{
			Id:     awssdk.String("a"),
			Filter: &types.AnalyticsFilterMemberPrefix{Value: "logs/"},
		},
	}

	encoded, _, err := encodeOutput(reflect.ValueOf(output))
	if err != nil {
		t.Fatal(err)
	}

	var decoded struct {
		AnalyticsConfiguration struct {
			ID     string            `json:"Id"`
			Filter map[string]string `json:"Filter"`
		}
	}
	if err := json.Unmarshal(encoded, &decoded); err != nil {
		t.Fatalf("%v in %s", err, encoded)
	}
	if decoded.AnalyticsConfiguration.ID != "a" || decoded.AnalyticsConfiguration.Filter["Prefix"] != "logs/" {
		t.Errorf("output = %s, want Filter {\"Prefix\": \"logs/\"}", encoded)
	}
}

func TestEncodeOutputWritesAnUnknownMemberOfAnyService(t *testing.T) {
	output := &ssm.GetExecutionPreviewOutput{
		ExecutionPreview: &ssmtypes.UnknownUnionMember{Tag: "Future", Value: []byte(`{}`)},
	}

	encoded, _, err := encodeOutput(reflect.ValueOf(output))
	if err != nil {
		t.Fatal(err)
	}

	var decoded struct {
		ExecutionPreview map[string]any
	}
	if err := json.Unmarshal(encoded, &decoded); err != nil {
		t.Fatalf("%v in %s", err, encoded)
	}
	if _, found := decoded.ExecutionPreview["Future"]; !found || len(decoded.ExecutionPreview) != 1 {
		t.Errorf("output = %s, want ExecutionPreview {\"Future\": ...}", encoded)
	}
}

func TestDecodeInputReadsADocumentAsAnyJSON(t *testing.T) {
	var input cognitoidentityprovider.CompleteWebAuthnRegistrationInput
	raw := json.RawMessage(`{"AccessToken":"t","Credential":{"id":"abc","response":{"n":1}}}`)

	if err := decodeInput(raw, &input); err != nil {
		t.Fatal(err)
	}

	credential, err := input.Credential.MarshalSmithyDocument()
	if err != nil {
		t.Fatal(err)
	}
	if string(credential) != `{"id":"abc","response":{"n":1}}` {
		t.Errorf("Credential = %s, want the JSON sent", credential)
	}
}

func TestEncodeValueWritesADocumentAsItsJSON(t *testing.T) {
	value := cognitodocument.NewLazyDocument(map[string]any{"id": "abc"})

	encoded, err := json.Marshal(unions.encodeValue(reflect.ValueOf(&value).Elem()))
	if err != nil {
		t.Fatal(err)
	}

	if string(encoded) != `{"id":"abc"}` {
		t.Errorf("encoded = %s, want {\"id\":\"abc\"}", encoded)
	}
}

func TestUnionsRoundTrip(t *testing.T) {
	raw := `{"Id":"m","Filter":{"And":{"AccessPointArn":null,"Prefix":"a/","Tags":null}}}`
	var configuration types.MetricsConfiguration
	if err := unions.decodeValue(json.RawMessage(raw), reflect.ValueOf(&configuration).Elem(), ""); err != nil {
		t.Fatal(err)
	}

	encoded, err := json.Marshal(unions.encodeValue(reflect.ValueOf(configuration)))
	if err != nil {
		t.Fatal(err)
	}

	var again types.MetricsConfiguration
	if err := unions.decodeValue(encoded, reflect.ValueOf(&again).Elem(), ""); err != nil {
		t.Fatalf("decode %s: %v", encoded, err)
	}
	if !reflect.DeepEqual(configuration, again) {
		t.Errorf("round trip changed the value: %s", encoded)
	}
}

// TestUnionsCoverEveryOperation walks every operation's input and output, for
// every service the invoker calls,
// and fails on an interface the union table doesn't list, so an SDK update
// that adds a union fails here rather than at a call.
func TestUnionsCoverEveryOperation(t *testing.T) {
	readerType := reflect.TypeFor[io.Reader]()

	seen := map[reflect.Type]bool{}
	var walk func(t reflect.Type, path string) []string
	walk = func(typ reflect.Type, path string) []string {
		if seen[typ] {
			return nil
		}
		seen[typ] = true
		switch typ.Kind() {
		case reflect.Interface:
			if typ.Implements(readerType) {
				return nil
			}
			if _, isDocument := documents[typ]; isDocument {
				return nil
			}
			known, found := unions.byInterface[typ]
			if !found {
				return []string{path + " (" + typ.String() + ")"}
			}
			// A variant's value can hold more unions.
			var missing []string
			for name, variant := range known.variants {
				value, _ := variant.Elem().FieldByName("Value")
				missing = append(missing, walk(value.Type, path+"."+name)...)
			}
			return missing
		case reflect.Pointer, reflect.Slice, reflect.Map:
			return walk(typ.Elem(), path)
		case reflect.Struct:
			var missing []string
			for field := range typ.Fields() {
				if field.IsExported() && field.Name != "ResultMetadata" {
					missing = append(missing, walk(field.Type, path+"."+field.Name)...)
				}
			}
			return missing
		default:
			return nil
		}
	}

	for service, newClient := range clients {
		client := reflect.ValueOf(newClient(awssdk.Config{Region: "us-east-1"}))
		for method := range client.Type().Methods() {
			if _, err := operationMethod(client, method.Name); err != nil {
				continue
			}
			signature := method.Type
			missing := walk(signature.In(2), method.Name+"Input")
			missing = append(missing, walk(signature.Out(0), method.Name+"Output")...)
			for _, path := range missing {
				t.Errorf("%s %s is a union the table doesn't list", service, path)
			}
		}
	}
}

func TestInstanceErrorReadsTheRefusedInput(t *testing.T) {
	tests := map[string]*catalog.RefusedInput{
		"A header you provided implies functionality that is not implemented":          {Location: model.Header},
		"A query parameter you provided implies functionality that is not implemented": {Location: model.Query},
		"GetBucketMetadataTableConfiguration is not implemented":                       nil,
	}
	for message, want := range tests {
		got := refusedInput(message)
		if !reflect.DeepEqual(got, want) {
			t.Errorf("refusedInput(%q) = %+v, want %+v", message, got, want)
		}
	}
}
