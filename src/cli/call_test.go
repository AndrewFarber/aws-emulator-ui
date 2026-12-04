package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestReadInputForms(t *testing.T) {
	file := filepath.Join(t.TempDir(), "input.json")
	if err := os.WriteFile(file, []byte(`{"Bucket":"from-file"}`), 0o600); err != nil {
		t.Fatal(err)
	}

	cases := map[string]struct {
		argument string
		stdin    string
		want     string
	}{
		"inline":   {`{"Bucket":"inline"}`, "", `{"Bucket":"inline"}`},
		"file":     {"@" + file, "", `{"Bucket":"from-file"}`},
		"stdin":    {"-", `{"Bucket":"from-stdin"}`, `{"Bucket":"from-stdin"}`},
		"no input": {"", "ignored", ""},
	}
	for label, c := range cases {
		got, err := readInput(c.argument, strings.NewReader(c.stdin))
		if err != nil {
			t.Errorf("%s: %v", label, err)
			continue
		}
		if string(got) != c.want {
			t.Errorf("%s: input = %q, want %q", label, got, c.want)
		}
	}
}

func TestReadInputRefusesInvalidJSONAndMissingFiles(t *testing.T) {
	for _, argument := range []string{"{nope", "@/no/such/file.json", "plain words"} {
		if _, err := readInput(argument, strings.NewReader("")); err == nil {
			t.Errorf("readInput(%q) succeeded, want an error", argument)
		}
	}
}
