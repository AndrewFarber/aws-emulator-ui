package catalog

import (
	"testing"
	"time"
)

func TestObservationsAreKeptPerKeyAndSorted(t *testing.T) {
	store := NewObservations()
	now := time.Now()

	store.Record("aws-emulator@1.0.1036", Observation{Service: "s3", Operation: "WriteGetObjectResponse", At: now})
	store.Record("aws-emulator@1.0.1036", Observation{Service: "s3", Operation: "GetBucketMetadataTableConfiguration", At: now})
	store.Record("aws-emulator:9297", Observation{Service: "sqs", Operation: "ListQueues", At: now})

	list := store.List("aws-emulator@1.0.1036")
	if len(list) != 2 {
		t.Fatalf("List = %+v, want 2 observations", list)
	}
	if list[0].Operation != "GetBucketMetadataTableConfiguration" || list[1].Operation != "WriteGetObjectResponse" {
		t.Errorf("List order = %s, %s; want sorted by operation", list[0].Operation, list[1].Operation)
	}
	if other := store.List("aws-emulator:9297"); len(other) != 1 || other[0].Service != "sqs" {
		t.Errorf("List for the instance key = %+v, want the sqs observation only", other)
	}
	if none := store.List("aws-emulator@2.0.0"); len(none) != 0 {
		t.Errorf("List for an unseen key = %+v, want none", none)
	}
}

func TestRecordingAgainKeepsTheLatestTime(t *testing.T) {
	store := NewObservations()
	first := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	second := first.Add(time.Hour)

	store.Record("key", Observation{Service: "s3", Operation: "WriteGetObjectResponse", At: first})
	store.Record("key", Observation{Service: "s3", Operation: "WriteGetObjectResponse", At: second})

	list := store.List("key")
	if len(list) != 1 || !list[0].At.Equal(second) {
		t.Errorf("List = %+v, want one observation at the later time", list)
	}
}
