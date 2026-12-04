// Package aws invokes AWS operations on an instance through the AWS SDK for
// Go: any operation of a known service by name, with JSON input and output,
// plus S3 file transfers. It is the only package that builds SDK service
// clients (ontology rule 2).
package aws

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"reflect"
	"slices"
	"strings"
	"time"

	awssdk "github.com/aws/aws-sdk-go-v2/aws"
	awsmiddleware "github.com/aws/aws-sdk-go-v2/aws/middleware"
	awshttp "github.com/aws/aws-sdk-go-v2/aws/transport/http"
	"github.com/aws/aws-sdk-go-v2/service/acm"
	"github.com/aws/aws-sdk-go-v2/service/apigatewayv2"
	"github.com/aws/aws-sdk-go-v2/service/cloudformation"
	"github.com/aws/aws-sdk-go-v2/service/cloudfront"
	"github.com/aws/aws-sdk-go-v2/service/cloudfrontkeyvaluestore"
	"github.com/aws/aws-sdk-go-v2/service/cloudtrail"
	"github.com/aws/aws-sdk-go-v2/service/cloudwatch"
	"github.com/aws/aws-sdk-go-v2/service/cloudwatchlogs"
	"github.com/aws/aws-sdk-go-v2/service/cognitoidentityprovider"
	"github.com/aws/aws-sdk-go-v2/service/ec2"
	"github.com/aws/aws-sdk-go-v2/service/ecr"
	"github.com/aws/aws-sdk-go-v2/service/eventbridge"
	"github.com/aws/aws-sdk-go-v2/service/iam"
	"github.com/aws/aws-sdk-go-v2/service/kms"
	"github.com/aws/aws-sdk-go-v2/service/lambda"
	"github.com/aws/aws-sdk-go-v2/service/rds"
	"github.com/aws/aws-sdk-go-v2/service/route53"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/secretsmanager"
	"github.com/aws/aws-sdk-go-v2/service/sesv2"
	"github.com/aws/aws-sdk-go-v2/service/sns"
	"github.com/aws/aws-sdk-go-v2/service/sqs"
	"github.com/aws/aws-sdk-go-v2/service/ssm"
	"github.com/aws/aws-sdk-go-v2/service/sts"
	"github.com/aws/aws-sdk-go-v2/service/wafv2"
	"github.com/aws/aws-sdk-go-v2/service/xray"
	"github.com/aws/smithy-go"
	smithyendpoints "github.com/aws/smithy-go/endpoints"
	"github.com/aws/smithy-go/middleware"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	awscloud "github.com/AndrewFarber/slipwork/src/engine/clouds/aws"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/invoke"
	"github.com/AndrewFarber/slipwork/src/engine/model"
)

// clients builds an SDK client per service. Adding a service is one line
// here, plus its SDK module in go.mod (and a vendorHash bump).
var clients = map[model.ServiceID]func(awssdk.Config) any{
	"acm":                     func(cfg awssdk.Config) any { return acm.NewFromConfig(cfg) },
	"apigatewayv2":            func(cfg awssdk.Config) any { return apigatewayv2.NewFromConfig(cfg) },
	"cloudformation":          func(cfg awssdk.Config) any { return cloudformation.NewFromConfig(cfg) },
	"cloudfront":              func(cfg awssdk.Config) any { return cloudfront.NewFromConfig(cfg) },
	"cloudfrontkeyvaluestore": func(cfg awssdk.Config) any { return newKeyValueStoreClient(cfg) },
	"cloudtrail":              func(cfg awssdk.Config) any { return cloudtrail.NewFromConfig(cfg) },
	"cloudwatch":              func(cfg awssdk.Config) any { return cloudwatch.NewFromConfig(cfg) },
	"cloudwatchlogs":          func(cfg awssdk.Config) any { return cloudwatchlogs.NewFromConfig(cfg) },
	"cognitoidentityprovider": func(cfg awssdk.Config) any { return cognitoidentityprovider.NewFromConfig(cfg) },
	"ec2":                     func(cfg awssdk.Config) any { return ec2.NewFromConfig(cfg) },
	"ecr":                     func(cfg awssdk.Config) any { return ecr.NewFromConfig(cfg) },
	"eventbridge":             func(cfg awssdk.Config) any { return eventbridge.NewFromConfig(cfg) },
	"iam":                     func(cfg awssdk.Config) any { return iam.NewFromConfig(cfg) },
	"kms":                     func(cfg awssdk.Config) any { return kms.NewFromConfig(cfg) },
	"lambda":                  func(cfg awssdk.Config) any { return lambda.NewFromConfig(cfg) },
	"rds":                     func(cfg awssdk.Config) any { return rds.NewFromConfig(cfg) },
	"route53":                 func(cfg awssdk.Config) any { return route53.NewFromConfig(cfg) },
	"s3":                      func(cfg awssdk.Config) any { return newS3Client(cfg) },
	"secretsmanager":          func(cfg awssdk.Config) any { return secretsmanager.NewFromConfig(cfg) },
	"sesv2":                   func(cfg awssdk.Config) any { return sesv2.NewFromConfig(cfg) },
	"sns":                     func(cfg awssdk.Config) any { return sns.NewFromConfig(cfg) },
	"sqs":                     func(cfg awssdk.Config) any { return sqs.NewFromConfig(cfg) },
	"ssm":                     func(cfg awssdk.Config) any { return ssm.NewFromConfig(cfg) },
	"sts":                     func(cfg awssdk.Config) any { return sts.NewFromConfig(cfg) },
	"wafv2":                   func(cfg awssdk.Config) any { return wafv2.NewFromConfig(cfg) },
	"xray":                    func(cfg awssdk.Config) any { return xray.NewFromConfig(cfg) },
}

// newKeyValueStoreClient returns a CloudFront KeyValueStore client for an
// instance. The SDK puts the store's account ID in front of the endpoint's
// host (000000000000.127.0.0.1), which can't resolve, so the instance's own
// host is put back. It also signs with SigV4 rather than the SigV4A its
// endpoint rules ask for: the emulator verifies SigV4 signatures, not SigV4A,
// and answers a SigV4A request AccessDenied.
func newKeyValueStoreClient(cfg awssdk.Config) *cloudfrontkeyvaluestore.Client {
	return cloudfrontkeyvaluestore.NewFromConfig(cfg, func(o *cloudfrontkeyvaluestore.Options) {
		o.EndpointResolverV2 = instanceHostResolver{next: cloudfrontkeyvaluestore.NewDefaultEndpointResolverV2()}
		o.AuthSchemePreference = []string{"sigv4"}
	})
}

// instanceHostResolver resolves a KeyValueStore endpoint as the SDK does,
// then calls the host of the endpoint it was given.
type instanceHostResolver struct {
	next cloudfrontkeyvaluestore.EndpointResolverV2
}

func (r instanceHostResolver) ResolveEndpoint(ctx context.Context, params cloudfrontkeyvaluestore.EndpointParameters) (smithyendpoints.Endpoint, error) {
	resolved, err := r.next.ResolveEndpoint(ctx, params)
	if err != nil || params.Endpoint == nil {
		return resolved, err
	}
	instance, err := url.Parse(*params.Endpoint)
	if err != nil {
		return smithyendpoints.Endpoint{}, fmt.Errorf("instance endpoint %q: %w", *params.Endpoint, err)
	}
	resolved.URI.Host = instance.Host
	return resolved, nil
}

// newS3Client returns an S3 client for an instance. It uses path-style
// addresses: the endpoint is an IP, so bucket subdomains can't resolve.
func newS3Client(cfg awssdk.Config) *s3.Client {
	return s3.NewFromConfig(cfg, func(o *s3.Options) {
		o.UsePathStyle = true
	})
}

// Invoker calls AWS operations through the SDK.
type Invoker struct{}

// NewInvoker returns an Invoker for the services in clients.
func NewInvoker() *Invoker {
	return &Invoker{}
}

// Cloud reports that this invoker speaks the AWS API.
func (*Invoker) Cloud() model.Cloud {
	return awscloud.Cloud
}

// Services lists the services this invoker can call, by name.
func (*Invoker) Services() []model.ServiceID {
	var services []model.ServiceID
	for service := range clients {
		services = append(services, service)
	}
	slices.Sort(services)
	return services
}

// Invoke sends one operation to the instance behind conn.
func (*Invoker) Invoke(ctx context.Context, conn instance.Conn, call invoke.Call) (invoke.Result, error) {
	awsConn, ok := conn.(awscloud.Conn)
	if !ok {
		return invoke.Result{}, fmt.Errorf("connection speaks %q: %w", conn.Cloud(), invoke.ErrNoInvoker)
	}
	newClient, ok := clients[call.Service]
	if !ok {
		return invoke.Result{}, fmt.Errorf("%q: %w", call.Service, invoke.ErrUnknownService)
	}

	client := reflect.ValueOf(newClient(awsConn.Config))
	method, err := operationMethod(client, call.Operation)
	if err != nil {
		return invoke.Result{}, fmt.Errorf("%s %s: %w", call.Service, call.Operation, err)
	}

	input := reflect.New(method.Type().In(1).Elem())
	if err := decodeInput(call.Input, input.Interface()); err != nil {
		return invoke.Result{}, fmt.Errorf("%s %s: %w", call.Service, call.Operation, err)
	}

	started := time.Now()
	returned := method.Call([]reflect.Value{reflect.ValueOf(ctx), input})
	duration := time.Since(started)

	if failure := returned[1]; !failure.IsNil() {
		return invoke.Result{}, instanceError(failure.Interface().(error))
	}
	output, requestID, err := encodeOutput(returned[0])
	if err != nil {
		return invoke.Result{}, fmt.Errorf("%s %s: %w", call.Service, call.Operation, err)
	}
	return invoke.Result{
		Output:     output,
		RequestID:  requestID,
		DurationMS: duration.Milliseconds(),
	}, nil
}

var (
	contextType = reflect.TypeFor[context.Context]()
	errorType   = reflect.TypeFor[error]()
	readerType  = reflect.TypeFor[io.Reader]()
)

// operationMethod returns the client's method for the operation, after
// checking it is one: the SDK writes every operation as
//
//	func (c *Client) Name(ctx context.Context, params *NameInput, optFns ...func(*Options)) (*NameOutput, error)
//
// so a client method that isn't an operation, such as Options, is refused.
func operationMethod(client reflect.Value, operation string) (reflect.Value, error) {
	method := client.MethodByName(operation)
	if !method.IsValid() {
		return reflect.Value{}, invoke.ErrUnknownOperation
	}

	signature := method.Type()
	if signature.NumIn() != 3 || signature.NumOut() != 2 || !signature.IsVariadic() {
		return reflect.Value{}, invoke.ErrUnknownOperation
	}
	if signature.In(0) != contextType || signature.Out(1) != errorType {
		return reflect.Value{}, invoke.ErrUnknownOperation
	}
	inputType := signature.In(1)
	outputType := signature.Out(0)
	if !isPointerToStructNamed(inputType, operation+"Input") {
		return reflect.Value{}, invoke.ErrUnknownOperation
	}
	if !isPointerToStructNamed(outputType, operation+"Output") {
		return reflect.Value{}, invoke.ErrUnknownOperation
	}

	if streams(inputType.Elem()) || streams(outputType.Elem()) || hasEventStream(outputType) {
		return reflect.Value{}, invoke.ErrStreaming
	}
	return method, nil
}

func isPointerToStructNamed(t reflect.Type, name string) bool {
	return t.Kind() == reflect.Pointer && t.Elem().Kind() == reflect.Struct && t.Elem().Name() == name
}

// streams reports whether a struct has a body field, such as PutObject's
// Body: an io.Reader, which JSON can't carry.
func streams(t reflect.Type) bool {
	for field := range t.Fields() {
		if field.Type.Kind() == reflect.Interface && field.Type.Implements(readerType) {
			return true
		}
	}
	return false
}

// hasEventStream reports whether an output carries an event stream, such as
// SelectObjectContent's. The SDK exposes one through a GetStream method.
func hasEventStream(outputType reflect.Type) bool {
	_, found := outputType.MethodByName("GetStream")
	return found
}

// decodeInput decodes JSON into an SDK input struct, refusing unknown
// members, and reading unions by member name. Empty input leaves the struct
// empty.
func decodeInput(raw json.RawMessage, input any) error {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return nil
	}
	if !json.Valid(trimmed) {
		return fmt.Errorf("%w: not one JSON value", invoke.ErrInvalidInput)
	}
	return unions.decodeValue(trimmed, reflect.ValueOf(input).Elem(), "")
}

// encodeOutput encodes an SDK output struct as JSON, keyed by member name,
// and returns the request ID from its metadata. The metadata itself is
// left out: it is the SDK's bookkeeping, not part of the operation's output.
func encodeOutput(output reflect.Value) (json.RawMessage, string, error) {
	value := output.Elem()
	members := map[string]any{}
	requestID := ""

	for field, fieldValue := range value.Fields() {
		if !field.IsExported() {
			continue
		}
		if field.Name == "ResultMetadata" {
			metadata := fieldValue.Interface().(middleware.Metadata)
			requestID, _ = awsmiddleware.GetRequestIDMetadata(metadata)
			continue
		}
		members[field.Name] = unions.encodeValue(fieldValue)
	}

	encoded, err := json.Marshal(members)
	if err != nil {
		return nil, "", fmt.Errorf("encode output: %w", err)
	}
	return encoded, requestID, nil
}

// instanceError turns an SDK error into an *invoke.InstanceError when the
// instance answered, keeping its HTTP status and error code. Other errors,
// such as a refused connection, are returned as they are.
func instanceError(err error) error {
	var response *awshttp.ResponseError
	if !errors.As(err, &response) {
		return err
	}

	failure := &invoke.InstanceError{
		Status:    response.HTTPStatusCode(),
		RequestID: response.ServiceRequestID(),
		Message:   err.Error(),
	}
	var apiErr smithy.APIError
	if errors.As(err, &apiErr) {
		failure.Code = apiErr.ErrorCode()
		failure.Message = apiErr.ErrorMessage()
	}
	if failure.Message == "" {
		failure.Message = failure.Code
	}
	if failure.Unsupported() {
		failure.Refused = refusedInput(failure.Message)
	}
	return failure
}

// refusedMessages are the messages AWS answers 501 with when the operation
// works but one header or query parameter asks for more than is
// implemented. AWS names the header or parameter in its own XML element,
// which the SDK doesn't keep, so only the location is known.
var refusedMessages = map[string]model.Location{
	"A header you provided implies functionality that is not implemented":          model.Header,
	"A query parameter you provided implies functionality that is not implemented": model.Query,
}

// refusedInput reads which kind of input a 501 refused, or nil when the
// whole operation is unimplemented.
func refusedInput(message string) *catalog.RefusedInput {
	for refusal, location := range refusedMessages {
		if strings.HasPrefix(message, refusal) {
			return &catalog.RefusedInput{Location: location}
		}
	}
	return nil
}
