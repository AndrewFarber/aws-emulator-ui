package catalog

import (
	"encoding/json"
	"io/fs"
	"testing"
	"testing/fstest"

	"github.com/AndrewFarber/slipwork/src/engine/instance"
)

func TestResourceType(t *testing.T) {
	data, err := json.Marshal(Catalog{
		Release: latest,
		ResourceTypes: []ResourceTypeCoverage{
			{ResourceType: "AWS::Lambda::Function", Level: Partial, Notes: "created"},
			{ResourceType: "AWS::S3::Bucket", Level: Works, Notes: "created"},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	store := NewStore(map[instance.Product]fs.FS{product: fstest.MapFS{
		latest.Version + "/catalog.json": &fstest.MapFile{Data: data},
	}})

	if got := store.ResourceType(latest, "AWS::S3::Bucket"); got.Level != Works {
		t.Errorf("a listed type = %+v, want works", got)
	}
	if got := store.ResourceType(latest, "AWS::SWF::Domain"); got.Level != None || got.Notes != notRecognised {
		t.Errorf("an unlisted type = %+v, want none: the release doesn't recognise it", got)
	}
	if got := store.ResourceType(older, "AWS::S3::Bucket"); got.Level != Unknown {
		t.Errorf("a release without a catalog = %+v, want unknown", got)
	}
}

func TestResourceTypeWithoutResourceTypesIsUnknown(t *testing.T) {
	got := testStore(t).ResourceType(latest, "AWS::S3::Bucket")

	if got.Level != Unknown {
		t.Errorf("a catalog without resource types = %+v, want unknown", got)
	}
}
