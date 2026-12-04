package aws

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/invoke"
)

// settingCase is one bucket setting the app's settings pages edit: its
// Put, Get and (when there is one) Delete operation, round-tripped against
// a real instance. Inputs name the bucket as {{bucket}}.
type settingCase struct {
	// put sets the setting; remove takes it off again ("" when S3 has no
	// such operation).
	put, putInput string
	get, getInput string
	// want appears in the Get's output once the setting is set.
	want   string
	remove string
	// removeInput defaults to the Get's input.
	removeInput string
	// setup prepares the bucket, such as enabling versioning for
	// replication; createInput replaces the bucket's CreateBucket input.
	setup       [][2]string
	createInput string
}

// settingCases cover every Put operation in the app's settings specs
// (src/frontend/src/features/s3/settings/specs.ts);
// TestSettingCasesCoverTheAppsSpecs checks that.
var settingCases = []settingCase{
	{
		put:      "PutBucketPolicy",
		putInput: `{"Bucket":"{{bucket}}","Policy":"{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Deny\",\"Principal\":\"*\",\"Action\":\"s3:DeleteBucket\",\"Resource\":\"arn:aws:s3:::{{bucket}}\"}]}"}`,
		get:      "GetBucketPolicy", want: `s3:DeleteBucket`,
		remove: "DeleteBucketPolicy",
	},
	{
		put:      "PutPublicAccessBlock",
		putInput: `{"Bucket":"{{bucket}}","PublicAccessBlockConfiguration":{"BlockPublicAcls":true,"IgnorePublicAcls":true,"BlockPublicPolicy":true,"RestrictPublicBuckets":true}}`,
		get:      "GetPublicAccessBlock", want: `"RestrictPublicBuckets":true`,
		remove: "DeletePublicAccessBlock",
	},
	{
		put:      "PutBucketOwnershipControls",
		putInput: `{"Bucket":"{{bucket}}","OwnershipControls":{"Rules":[{"ObjectOwnership":"ObjectWriter"}]}}`,
		get:      "GetBucketOwnershipControls", want: `"ObjectWriter"`,
		remove: "DeleteBucketOwnershipControls",
	},
	{
		// A public ACL needs the ownership that allows ACLs, and no block
		// on public ACLs, which new buckets have.
		setup: [][2]string{
			{"PutBucketOwnershipControls", `{"Bucket":"{{bucket}}","OwnershipControls":{"Rules":[{"ObjectOwnership":"BucketOwnerPreferred"}]}}`},
			{"DeletePublicAccessBlock", `{"Bucket":"{{bucket}}"}`},
		},
		put:      "PutBucketAcl",
		putInput: `{"Bucket":"{{bucket}}","ACL":"public-read"}`,
		get:      "GetBucketAcl", want: `"http://acs.amazonaws.com/groups/global/AllUsers"`,
	},
	{
		put:      "PutBucketAbac",
		putInput: `{"Bucket":"{{bucket}}","AbacStatus":{"Status":"Enabled"}}`,
		get:      "GetBucketAbac", want: `"Enabled"`,
	},
	{
		put:      "PutBucketVersioning",
		putInput: `{"Bucket":"{{bucket}}","VersioningConfiguration":{"Status":"Enabled"}}`,
		get:      "GetBucketVersioning", want: `"Status":"Enabled"`,
	},
	{
		put:      "PutBucketEncryption",
		putInput: `{"Bucket":"{{bucket}}","ServerSideEncryptionConfiguration":{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"aws:kms"}}]}}`,
		get:      "GetBucketEncryption", want: `"aws:kms"`,
		remove: "DeleteBucketEncryption",
	},
	{
		put:      "PutBucketLifecycleConfiguration",
		putInput: `{"Bucket":"{{bucket}}","LifecycleConfiguration":{"Rules":[{"ID":"expire-logs","Status":"Enabled","Filter":{"Prefix":"logs/"},"Expiration":{"Days":30}}]}}`,
		get:      "GetBucketLifecycleConfiguration", want: `"expire-logs"`,
		remove: "DeleteBucketLifecycle",
	},
	{
		setup: [][2]string{
			{"PutBucketVersioning", `{"Bucket":"{{bucket}}","VersioningConfiguration":{"Status":"Enabled"}}`},
			{"CreateBucket", `{"Bucket":"{{bucket}}-copy"}`},
			{"PutBucketVersioning", `{"Bucket":"{{bucket}}-copy","VersioningConfiguration":{"Status":"Enabled"}}`},
		},
		put:      "PutBucketReplication",
		putInput: `{"Bucket":"{{bucket}}","ReplicationConfiguration":{"Role":"arn:aws:iam::000000000000:role/replication","Rules":[{"ID":"copy","Status":"Enabled","Priority":1,"Filter":{},"DeleteMarkerReplication":{"Status":"Disabled"},"Destination":{"Bucket":"arn:aws:s3:::{{bucket}}-copy"}}]}}`,
		get:      "GetBucketReplication", want: `"copy"`,
		remove: "DeleteBucketReplication",
	},
	{
		createInput: `{"Bucket":"{{bucket}}","ObjectLockEnabledForBucket":true}`,
		put:         "PutObjectLockConfiguration",
		putInput:    `{"Bucket":"{{bucket}}","ObjectLockConfiguration":{"ObjectLockEnabled":"Enabled","Rule":{"DefaultRetention":{"Mode":"GOVERNANCE","Days":1}}}}`,
		get:         "GetObjectLockConfiguration", want: `"GOVERNANCE"`,
	},
	{
		put:      "PutBucketDefaultStorageClass",
		putInput: `{"Bucket":"{{bucket}}","DefaultStorageClassConfiguration":{"DefaultStorageClass":"INTELLIGENT_TIERING"}}`,
		get:      "GetBucketDefaultStorageClass", want: `"INTELLIGENT_TIERING"`,
	},
	{
		put:      "PutBucketAccelerateConfiguration",
		putInput: `{"Bucket":"{{bucket}}","AccelerateConfiguration":{"Status":"Enabled"}}`,
		get:      "GetBucketAccelerateConfiguration", want: `"Status":"Enabled"`,
	},
	{
		put:      "PutBucketRequestPayment",
		putInput: `{"Bucket":"{{bucket}}","RequestPaymentConfiguration":{"Payer":"Requester"}}`,
		get:      "GetBucketRequestPayment", want: `"Requester"`,
	},
	{
		put:      "PutBucketTagging",
		putInput: `{"Bucket":"{{bucket}}","Tagging":{"TagSet":[{"Key":"team","Value":"settings"}]}}`,
		get:      "GetBucketTagging", want: `"settings"`,
		remove: "DeleteBucketTagging",
	},
	{
		put:      "PutBucketCors",
		putInput: `{"Bucket":"{{bucket}}","CORSConfiguration":{"CORSRules":[{"AllowedMethods":["GET"],"AllowedOrigins":["https://example.com"]}]}}`,
		get:      "GetBucketCors", want: `"https://example.com"`,
		remove: "DeleteBucketCors",
	},
	{
		put:      "PutBucketWebsite",
		putInput: `{"Bucket":"{{bucket}}","WebsiteConfiguration":{"IndexDocument":{"Suffix":"index.html"}}}`,
		get:      "GetBucketWebsite", want: `"index.html"`,
		remove: "DeleteBucketWebsite",
	},
	{
		put:      "PutBucketNotificationConfiguration",
		putInput: `{"Bucket":"{{bucket}}","NotificationConfiguration":{"EventBridgeConfiguration":{}}}`,
		get:      "GetBucketNotificationConfiguration", want: `"EventBridgeConfiguration":{}`,
	},
	{
		setup:    [][2]string{{"CreateBucket", `{"Bucket":"{{bucket}}-logs"}`}},
		put:      "PutBucketLogging",
		putInput: `{"Bucket":"{{bucket}}","BucketLoggingStatus":{"LoggingEnabled":{"TargetBucket":"{{bucket}}-logs","TargetPrefix":"access/"}}}`,
		get:      "GetBucketLogging", want: `"access/"`,
	},
	{
		put:      "PutBucketAnalyticsConfiguration",
		putInput: `{"Bucket":"{{bucket}}","Id":"report","AnalyticsConfiguration":{"Id":"report","Filter":{"Prefix":"logs/"},"StorageClassAnalysis":{}}}`,
		get:      "ListBucketAnalyticsConfigurations", want: `"report"`,
		remove: "DeleteBucketAnalyticsConfiguration", removeInput: `{"Bucket":"{{bucket}}","Id":"report"}`,
	},
	{
		setup:    [][2]string{{"CreateBucket", `{"Bucket":"{{bucket}}-inventory"}`}},
		put:      "PutBucketInventoryConfiguration",
		putInput: `{"Bucket":"{{bucket}}","Id":"weekly","InventoryConfiguration":{"Id":"weekly","IsEnabled":true,"IncludedObjectVersions":"Current","Schedule":{"Frequency":"Weekly"},"Destination":{"S3BucketDestination":{"Bucket":"arn:aws:s3:::{{bucket}}-inventory","Format":"CSV"}}}}`,
		get:      "ListBucketInventoryConfigurations", want: `"weekly"`,
		remove: "DeleteBucketInventoryConfiguration", removeInput: `{"Bucket":"{{bucket}}","Id":"weekly"}`,
	},
	{
		put:      "PutBucketMetricsConfiguration",
		putInput: `{"Bucket":"{{bucket}}","Id":"all","MetricsConfiguration":{"Id":"all"}}`,
		get:      "ListBucketMetricsConfigurations", want: `"all"`,
		remove: "DeleteBucketMetricsConfiguration", removeInput: `{"Bucket":"{{bucket}}","Id":"all"}`,
	},
	{
		put:      "PutBucketIntelligentTieringConfiguration",
		putInput: `{"Bucket":"{{bucket}}","Id":"archive","IntelligentTieringConfiguration":{"Id":"archive","Status":"Enabled","Tierings":[{"Days":90,"AccessTier":"ARCHIVE_ACCESS"}]}}`,
		get:      "ListBucketIntelligentTieringConfigurations", want: `"archive"`,
		remove: "DeleteBucketIntelligentTieringConfiguration", removeInput: `{"Bucket":"{{bucket}}","Id":"archive"}`,
	},
}

// The Phase 3 check: each bucket setting the app edits round-trips through
// a real instance: set, read back, and, where S3 can, remove.
func TestBucketSettingsRoundTrip(t *testing.T) {
	registry, started := startInstance(t)
	caller := invoke.NewCaller(registry, catalog.NewObservations(), NewInvoker())
	callee := started.ID()

	for i, setting := range settingCases {
		t.Run(setting.put, func(t *testing.T) {
			bucket := "settings-" + strings.ToLower(strings.TrimPrefix(setting.put, "Put"))
			if len(bucket) > 50 {
				bucket = bucket[:50]
			}
			bucket = strings.TrimRight(bucket, "-") + "-" + string(rune('a'+i%26))
			fill := func(input string) string { return strings.ReplaceAll(input, "{{bucket}}", bucket) }
			send := func(operation, input string) (string, error) {
				return callOnce(caller, callee, operation, fill(input))
			}
			must := func(operation, input string) string {
				t.Helper()
				output, err := send(operation, input)
				if err != nil {
					t.Fatalf("%s: %v", operation, err)
				}
				return output
			}

			must("CreateBucket", cmpOr(setting.createInput, `{"Bucket":"{{bucket}}"}`))
			for _, step := range setting.setup {
				must(step[0], step[1])
			}
			getInput := cmpOr(setting.getInput, `{"Bucket":"{{bucket}}"}`)

			must(setting.put, setting.putInput)
			if got := must(setting.get, getInput); !strings.Contains(got, setting.want) {
				t.Fatalf("%s after %s = %s, want %s in it", setting.get, setting.put, got, setting.want)
			}

			if setting.remove == "" {
				return
			}
			must(setting.remove, cmpOr(setting.removeInput, getInput))
			got, err := send(setting.get, getInput)
			if err == nil && strings.Contains(got, setting.want) {
				t.Errorf("%s after %s = %s, still set", setting.get, setting.remove, got)
			}
			var instanceErr *invoke.InstanceError
			if err != nil && (!errors.As(err, &instanceErr) || instanceErr.Status != 404 || instanceErr.Code == "NoSuchBucket") {
				t.Errorf("%s after %s: %v, want a 404 saying it isn't set", setting.get, setting.remove, err)
			}
		})
	}
}

// callOnce sends one S3 operation and returns its output as compact JSON.
func callOnce(caller *invoke.Caller, callee instance.ID, operation, input string) (string, error) {
	result, err := caller.Call(context.Background(), invoke.Call{
		Instance:  callee,
		Service:   "s3",
		Operation: operation,
		Input:     json.RawMessage(input),
	})
	if err != nil {
		return "", err
	}
	return string(result.Output), nil
}

func cmpOr(value, fallback string) string {
	if value != "" {
		return value
	}
	return fallback
}

// settingsSpecs is the app's list of bucket settings.
const settingsSpecs = "../../../frontend/src/features/s3/settings/specs.ts"

// putOperation finds each spec's Put operation: put: "PutBucketCors".
var putOperation = regexp.MustCompile(`\bput: "([A-Za-z]+)"`)

// TestSettingCasesCoverTheAppsSpecs keeps the round trips above in step with
// the app: every Put operation a settings spec calls has a case here.
func TestSettingCasesCoverTheAppsSpecs(t *testing.T) {
	data, err := os.ReadFile(settingsSpecs)
	if err != nil {
		t.Fatal(err)
	}
	var tested []string
	for _, setting := range settingCases {
		tested = append(tested, setting.put)
	}

	matches := putOperation.FindAllStringSubmatch(string(data), -1)
	if len(matches) == 0 {
		t.Fatalf("found no put operations in %s", settingsSpecs)
	}
	for _, match := range matches {
		if !slices.Contains(tested, match[1]) {
			t.Errorf("the app's settings call %s, which has no round-trip case here", match[1])
		}
	}
}
