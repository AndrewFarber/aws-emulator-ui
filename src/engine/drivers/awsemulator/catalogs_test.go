package awsemulator

import (
	"encoding/json"
	"io/fs"
	"os"
	"slices"
	"testing"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/model"
)

// pinnedRelease is the release nix/aws-emulator.json pins: the one slipwork
// runs, which must have a catalog (run `just catalog` after bumping it).
func pinnedRelease(t *testing.T) instance.Release {
	t.Helper()
	data, err := os.ReadFile("../../../../nix/aws-emulator.json")
	if err != nil {
		t.Fatal(err)
	}
	var pinned struct {
		Version string `json:"version"`
	}
	if err := json.Unmarshal(data, &pinned); err != nil {
		t.Fatal(err)
	}
	return instance.Release{Product: Product, Version: pinned.Version}
}

func TestCatalogsHoldThePinnedReleaseOnly(t *testing.T) {
	store := catalog.NewStore(map[instance.Product]fs.FS{Product: Catalogs()})

	got := store.Releases(Product)

	if want := []instance.Release{pinnedRelease(t)}; !slices.Equal(got, want) {
		t.Errorf("catalogs for %v, want %v; run `just catalog`", got, want)
	}
}

// TestS3Coverage is Phase 2's check: S3 in the pinned release has 115
// operations modeled, 110 implemented, 4 stubs and 1 not wired.
func TestS3Coverage(t *testing.T) {
	store := catalog.NewStore(map[instance.Product]fs.FS{Product: Catalogs()})
	status := instance.Status{Product: Product, Release: pinnedRelease(t), ReleaseBasis: instance.Known}

	description, err := store.DescribeService(status, "s3", nil)
	if err != nil {
		t.Fatal(err)
	}

	counts := map[catalog.Level]int{}
	var none []string
	for _, operation := range description.Operations {
		counts[operation.Coverage.Level]++
		if operation.Coverage.Level == catalog.None {
			none = append(none, operation.Name)
		}
	}
	if len(description.Operations) != 115 {
		t.Errorf("%d operations modeled, want 115", len(description.Operations))
	}
	if implemented := counts[catalog.Works] + counts[catalog.Partial]; implemented != 110 {
		t.Errorf("%d implemented, want 110", implemented)
	}
	wantNone := []string{
		"CreateBucketMetadataTableConfiguration",
		"DeleteBucketMetadataTableConfiguration",
		"GetBucketMetadataTableConfiguration",
		"SelectObjectContent",
		"WriteGetObjectResponse",
	}
	if !slices.Equal(none, wantNone) {
		t.Errorf("none = %v, want the 4 stubs and SelectObjectContent, which isn't wired", none)
	}
	if counts[catalog.Unknown] != 0 || counts[catalog.Verified] != 0 {
		t.Errorf("counts = %v: the source can't say unknown or verified", counts)
	}

	for _, operation := range description.Operations {
		ids := []model.SchemaID{operation.Input, operation.Output}
		if _, err := store.Schemas(status.Release, "s3", ids); err != nil {
			t.Errorf("%s: %v", operation.Name, err)
		}
	}
}

// TestEveryServiceLoads describes every service the pinned release's catalog
// has, and reads every operation's schemas: a service added to the extractor
// (Phase 5 added SQS) needs nothing else to be described.
func TestEveryServiceLoads(t *testing.T) {
	store := catalog.NewStore(map[instance.Product]fs.FS{Product: Catalogs()})
	status := instance.Status{Product: Product, Release: pinnedRelease(t), ReleaseBasis: instance.Known}

	var listed []string
	for _, summary := range store.ListServices(status, nil).Services {
		listed = append(listed, string(summary.Service))
		description, err := store.DescribeService(status, summary.Service, nil)
		if err != nil {
			t.Errorf("%s: %v", summary.Service, err)
			continue
		}
		if len(description.Operations) != summary.Operations || summary.Operations == 0 {
			t.Errorf("%s: %d operations described, %d counted", summary.Service, len(description.Operations), summary.Operations)
		}
		for _, operation := range description.Operations {
			ids := []model.SchemaID{operation.Input, operation.Output}
			if _, err := store.Schemas(status.Release, summary.Service, ids); err != nil {
				t.Errorf("%s %s: %v", summary.Service, operation.Name, err)
			}
		}
	}
	if want := []string{"acm", "apigatewayv2", "cloudformation", "cloudfront", "cloudfrontkeyvaluestore", "cloudtrail", "cloudwatch", "cloudwatchlogs", "cognitoidentityprovider", "ec2", "ecr", "eventbridge", "iam", "kms", "lambda", "rds", "route53", "s3", "secretsmanager", "sesv2", "sns", "sqs", "ssm", "sts", "wafv2", "xray"}; !slices.Equal(listed, want) {
		t.Errorf("services = %v, want %v", listed, want)
	}
}
