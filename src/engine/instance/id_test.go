package instance

import "testing"

func TestNewIDAndParseIDAgree(t *testing.T) {
	id, err := NewID("aws-emulator", 9297)
	if err != nil {
		t.Fatal(err)
	}
	if id != "aws-emulator:9297" {
		t.Errorf("NewID = %q, want aws-emulator:9297", id)
	}

	parsed, err := ParseID(string(id))
	if err != nil {
		t.Fatal(err)
	}
	if parsed.Product() != "aws-emulator" || parsed.Port() != 9297 {
		t.Errorf("parsed %q as product %q port %d", parsed, parsed.Product(), parsed.Port())
	}
}

func TestNewIDRefusesBadParts(t *testing.T) {
	cases := map[string]struct {
		product Product
		port    int
	}{
		"empty product":     {"", 9297},
		"uppercase product": {"AWS", 9297},
		"spaced product":    {"aws emulator", 9297},
		"trailing hyphen":   {"aws-", 9297},
		"port zero":         {"aws-emulator", 0},
		"port too high":     {"aws-emulator", 70000},
	}
	for label, c := range cases {
		if _, err := NewID(c.product, c.port); err == nil {
			t.Errorf("%s: NewID(%q, %d) succeeded, want an error", label, c.product, c.port)
		}
	}
}

func TestParseIDRefusesMalformedIDs(t *testing.T) {
	for _, s := range []string{"", "aws-emulator", "aws-emulator:", "aws-emulator:port", ":9297", "aws-emulator:9297:1"} {
		if _, err := ParseID(s); err == nil {
			t.Errorf("ParseID(%q) succeeded, want an error", s)
		}
	}
}

func TestReleaseString(t *testing.T) {
	known := Release{Product: "aws-emulator", Version: "1.0.1036"}
	if got := known.String(); got != "aws-emulator@1.0.1036" {
		t.Errorf("String() = %q, want aws-emulator@1.0.1036", got)
	}
	if got := (Release{}).String(); got != "" {
		t.Errorf("zero Release String() = %q, want empty", got)
	}
}
