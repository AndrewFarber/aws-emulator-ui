package typegen

import (
	"context"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/AndrewFarber/slipwork/src/engine/rpc"
	"github.com/AndrewFarber/slipwork/src/engine/wiring"
)

// committedTypes is where the generated module lives, relative to this package.
var committedTypes = filepath.Join("..", "..", "frontend", "src", "api", "types.ts")

// The committed types must be exactly what the engine's methods generate, so
// the app can't call the engine with stale types (ontology rule 11).
func TestCommittedTypesAreUpToDate(t *testing.T) {
	want, err := Generate(wiring.New("test", "").Router.Methods())
	if err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(committedTypes)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != want {
		t.Errorf("%s is stale; run `just types`", committedTypes)
	}
}

type sample struct {
	Name     string            `json:"name"`
	Note     string            `json:"note,omitempty"`
	Tags     []string          `json:"tags"`
	Labels   map[string]string `json:"labels,omitempty"`
	Parent   *sample           `json:"parent"`
	Data     []byte            `json:"data"`
	Skipped  string            `json:"-"`
	internal string            //nolint:unused // unexported on purpose: the test checks it is skipped
}

// methodWith returns a method whose params are P and result is R.
func methodWith[P, R any](name string) rpc.Method {
	router := rpc.NewRouter()
	rpc.Handle(router, rpc.Method{Name: name}, func(context.Context, P) (R, error) {
		var zero R
		return zero, nil
	})
	return router.Methods()[len(router.Methods())-1]
}

func TestFieldsBecomeOptionalOrNullable(t *testing.T) {
	module, err := Generate([]rpc.Method{methodWith[sample, struct{}]("sample.get")})
	if err != nil {
		t.Fatal(err)
	}

	for _, want := range []string{
		"  name: string\n",
		"  note?: string\n",                   // omitempty: may be left out
		"  tags: string[] | null\n",           // a nil slice encodes as null
		"  labels?: Record<string, string>\n", // omitempty map: left out instead
		"  parent: sample | null\n",           // a nil pointer encodes as null
		"  data: string\n",                    // []byte travels as base64
	} {
		if !strings.Contains(module, want) {
			t.Errorf("module lacks %q:\n%s", want, module)
		}
	}
	for _, unwanted := range []string{"Skipped", "internal"} {
		if strings.Contains(module, unwanted) {
			t.Errorf("module includes %s, which never travels:\n%s", unwanted, module)
		}
	}
}

func TestMethodKeysAreQuotedOnlyWhenNeeded(t *testing.T) {
	module, err := Generate([]rpc.Method{
		methodWith[struct{}, struct{}]("call"),
		methodWith[struct{}, struct{}]("instances.list"),
	})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(module, "  call: {\n") || !strings.Contains(module, `  "instances.list": {`) {
		t.Errorf("keys quoted wrongly:\n%s", module)
	}
}

func TestLongUnionsWrapLikeBiome(t *testing.T) {
	short := union("export type A =", []string{`"a"`, `"b"`})
	if short != "export type A = \"a\" | \"b\"\n" {
		t.Errorf("short union = %q", short)
	}
	long := union("export type ErrorKind =", []string{
		`"conflict"`, `"unavailable"`, `"unsupported"`, `"notFound"`, `"invalid"`, `"instance"`,
	})
	if !strings.HasPrefix(long, "export type ErrorKind =\n  | \"conflict\"\n") {
		t.Errorf("long union = %q, want one option per line", long)
	}
}

type first struct{ A string }

// The same Go name in two packages would collide in TypeScript.
func TestNameCollisionsAreReported(t *testing.T) {
	g := &generator{named: map[reflect.Type]string{}, owners: map[string]reflect.Type{}}
	g.owners["first"] = reflect.TypeFor[sample]()

	if err := g.collect(reflect.TypeFor[first]()); err == nil {
		t.Error("collect accepted a type whose TypeScript name is taken")
	}
}
