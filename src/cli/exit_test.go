package main

import (
	"bytes"
	"errors"
	"testing"
)

func TestExitCodes(t *testing.T) {
	cases := map[string]struct {
		err  error
		want int
	}{
		"success":     {nil, exitOK},
		"plain error": {errors.New("boom"), exitError},
		"usage":       {usageError(errors.New("bad flag")), exitUsage},
		"unsupported": {unsupportedError(errors.New("501")), exitUnsupported},
	}
	for label, c := range cases {
		if got := exitCode(c.err); got != c.want {
			t.Errorf("%s: exitCode = %d, want %d", label, got, c.want)
		}
	}
}

// runCLI runs the CLI with args and returns its exit code and stderr.
func runCLI(t *testing.T, args ...string) (int, string) {
	t.Helper()
	root := newRootCmd()
	var stdout, stderr bytes.Buffer
	root.SetOut(&stdout)
	root.SetErr(&stderr)
	root.SetArgs(args)
	return run(root), stderr.String()
}

func TestBadUsageExitsWithTwo(t *testing.T) {
	cases := map[string][]string{
		"unknown command":  {"frobnicate"},
		"unknown flag":     {"call", "--nope", "s3", "ListBuckets"},
		"too few args":     {"call", "s3"},
		"too many args":    {"call", "s3", "ListBuckets", "{}", "extra"},
		"invalid input":    {"call", "s3", "ListBuckets", "{nope"},
		"stray argument":   {"instances", "now"},
		"malformed choice": {"call", "--instance", "not an id", "s3", "ListBuckets"},
	}
	for label, args := range cases {
		t.Setenv("HOME", t.TempDir())
		if code, stderr := runCLI(t, args...); code != exitUsage {
			t.Errorf("%s: exit code %d, want %d\n%s", label, code, exitUsage, stderr)
		}
	}
}
