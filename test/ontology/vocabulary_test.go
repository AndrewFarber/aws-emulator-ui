// Package ontology_test checks that the engine's domain code uses the words in
// docs/ontology.md, not their banned synonyms.
//
// It checks only the domain packages and the generated protocol types, where
// the ontology's terms apply. General code, such as CDK assembly handling or
// React providers, keeps the ordinary programming meaning of words like
// "target" and "provider".
package ontology_test

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
	"unicode"
)

// bannedWords maps each banned word (and its plural) to the ontology term to
// use instead. See the "Words" table in docs/ontology.md.
var bannedWords = map[string]string{
	"backend":      "instance",
	"backends":     "instances",
	"kind":         "product",
	"kinds":        "products",
	"target":       "instance",
	"targets":      "instances",
	"provider":     "cloud",
	"providers":    "clouds",
	"environment":  "instance",
	"environments": "instances",
	"shape":        "schema",
	"shapes":       "schemas",
	"capability":   "coverage",
	"capabilities": "coverage",
	"payload":      "schema, input or output",
	"payloads":     "schemas",
	"emulator":     "instance or product",
	"emulators":    "instances or products",
	"project":      "assembly",
	"projects":     "assemblies",
	"provision":    "deploy",
	"provisions":   "deploys",
	"provisioning": "deployment",
}

// domainGoDirs are the Go packages the ontology governs, relative to the
// repository root. Each is checked if it exists; subfolders are included.
var domainGoDirs = []string{
	"src/engine/instance",
	"src/engine/model",
	"src/engine/catalog",
	"src/engine/invoke",
	"src/engine/rpc",
	"src/engine/clouds",
}

// rootOnlyGoDirs are checked without their subfolders: the engine root holds
// domain code, but its subfolders include general code like cdk/.
var rootOnlyGoDirs = []string{
	"src/engine",
}

// skippedGoDirs are domain subfolders whose job is to speak a foreign
// vocabulary: Smithy calls schemas "shapes".
var skippedGoDirs = []string{
	"src/engine/model/smithy",
}

// allowedWords are banned words a domain package may still use: the model
// package names the "payload" member location (Smithy @httpPayload), and the
// rpc package, the engine's error mapping and the generated protocol types
// carry the ontology's "error kind" closed set.
var allowedWords = map[string][]string{
	"src/engine":           {"kind", "kinds"},
	"src/engine/model":     {"payload"},
	"src/engine/rpc":       {"kind"},
	"src/frontend/src/api": {"kind"}, // the generated protocol types
}

// domainTSFiles are generated protocol types, checked if they exist.
var domainTSFiles = []string{
	"src/frontend/src/api/types.ts",
}

// finding is one banned word in one identifier.
type finding struct {
	Identifier string
	Word       string
}

func TestRepositoryUsesOntologyWords(t *testing.T) {
	root, err := filepath.Abs(filepath.Join("..", ".."))
	if err != nil {
		t.Fatal(err)
	}

	for _, dir := range domainGoDirs {
		checkGoDir(t, root, dir, true)
	}
	for _, dir := range rootOnlyGoDirs {
		checkGoDir(t, root, dir, false)
	}
	for _, file := range domainTSFiles {
		checkTSFile(t, root, file)
	}
}

func checkGoDir(t *testing.T, root, dir string, recursive bool) {
	t.Helper()
	start := filepath.Join(root, dir)
	if _, err := os.Stat(start); os.IsNotExist(err) {
		return
	}

	err := filepath.WalkDir(start, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		relative, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		relative = filepath.ToSlash(relative)

		if entry.IsDir() {
			if slices.Contains(skippedGoDirs, relative) {
				return filepath.SkipDir
			}
			if !recursive && path != start {
				return filepath.SkipDir
			}
			return nil
		}
		if !strings.HasSuffix(path, ".go") {
			return nil
		}

		source, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		findings, err := goFindings(source)
		if err != nil {
			return err
		}
		reportFindings(t, relative, removeAllowed(findings, allowedFor(relative)))
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

func checkTSFile(t *testing.T, root, file string) {
	t.Helper()
	source, err := os.ReadFile(filepath.Join(root, file))
	if os.IsNotExist(err) {
		return
	}
	if err != nil {
		t.Fatal(err)
	}
	reportFindings(t, file, removeAllowed(tsFindings(source), allowedFor(file)))
}

func reportFindings(t *testing.T, file string, findings []finding) {
	t.Helper()
	for _, f := range findings {
		t.Errorf("%s: %q uses %q; the ontology says %q (docs/ontology.md, Words)",
			file, f.Identifier, f.Word, bannedWords[f.Word])
	}
}

// allowedFor returns the banned words the file's package may use.
func allowedFor(relative string) []string {
	return allowedWords[filepath.ToSlash(filepath.Dir(relative))]
}

func removeAllowed(findings []finding, allowed []string) []finding {
	var kept []finding
	for _, f := range findings {
		if !slices.Contains(allowed, f.Word) {
			kept = append(kept, f)
		}
	}
	return kept
}

// goFindings returns the banned words in a Go file's declared names: the
// package, types, functions, methods, fields, parameters, variables and
// constants, and the names in json struct tags. Uses of names declared
// elsewhere (a library's Kind, say) are not checked.
func goFindings(source []byte) ([]finding, error) {
	files := token.NewFileSet()
	file, err := parser.ParseFile(files, "", source, parser.SkipObjectResolution)
	if err != nil {
		return nil, err
	}

	var names []string
	names = append(names, file.Name.Name)
	ast.Inspect(file, func(node ast.Node) bool {
		names = append(names, declaredNames(node)...)
		return true
	})
	return findingsIn(names), nil
}

// declaredNames returns the names a single syntax node declares.
func declaredNames(node ast.Node) []string {
	switch n := node.(type) {
	case *ast.FuncDecl:
		return []string{n.Name.Name}
	case *ast.TypeSpec:
		return []string{n.Name.Name}
	case *ast.ValueSpec:
		return identNames(n.Names)
	case *ast.Field:
		return append(identNames(n.Names), jsonTagName(n.Tag)...)
	case *ast.AssignStmt:
		if n.Tok == token.DEFINE {
			return exprNames(n.Lhs)
		}
	case *ast.RangeStmt:
		if n.Tok == token.DEFINE {
			return exprNames([]ast.Expr{n.Key, n.Value})
		}
	}
	return nil
}

func identNames(idents []*ast.Ident) []string {
	var names []string
	for _, ident := range idents {
		names = append(names, ident.Name)
	}
	return names
}

func exprNames(exprs []ast.Expr) []string {
	var names []string
	for _, expr := range exprs {
		if ident, ok := expr.(*ast.Ident); ok {
			names = append(names, ident.Name)
		}
	}
	return names
}

// jsonTagName returns the field's name in its json tag, if it has one.
func jsonTagName(tag *ast.BasicLit) []string {
	if tag == nil {
		return nil
	}
	unquoted, err := strconv.Unquote(tag.Value)
	if err != nil {
		return nil
	}
	name, _, _ := strings.Cut(reflect.StructTag(unquoted).Get("json"), ",")
	if name == "" || name == "-" {
		return nil
	}
	return []string{name}
}

// tsDeclaration matches a declared name in generated TypeScript types:
// `type X`, `interface X`, `enum X`, `const X`, and properties `x:` or `x?:`.
var tsDeclaration = regexp.MustCompile(
	`(?m)\b(?:type|interface|enum|const)\s+([A-Za-z_$][\w$]*)|^\s*([A-Za-z_$][\w$]*)\??:`)

// tsFindings returns the banned words in a TypeScript file's declared names.
func tsFindings(source []byte) []finding {
	var names []string
	for _, match := range tsDeclaration.FindAllSubmatch(source, -1) {
		for _, group := range match[1:] {
			if len(group) > 0 {
				names = append(names, string(group))
			}
		}
	}
	return findingsIn(names)
}

func findingsIn(names []string) []finding {
	var findings []finding
	for _, name := range names {
		for _, word := range splitWords(name) {
			if _, banned := bannedWords[word]; banned {
				findings = append(findings, finding{Identifier: name, Word: word})
			}
		}
	}
	return findings
}

// splitWords breaks an identifier into lowercase words:
// "awsBackendID" and "aws_backend_id" both give ["aws", "backend", "id"].
func splitWords(identifier string) []string {
	runes := []rune(identifier)
	var words []string
	var current []rune

	flush := func() {
		if len(current) > 0 {
			words = append(words, strings.ToLower(string(current)))
			current = nil
		}
	}

	for i, r := range runes {
		if !unicode.IsLetter(r) && !unicode.IsDigit(r) {
			flush()
			continue
		}
		if i > 0 && startsNewWord(runes, i) {
			flush()
		}
		current = append(current, r)
	}
	flush()
	return words
}

// startsNewWord reports whether the rune at i begins a new camelCase word:
// "aB" splits before B, and "IDName" splits before Name.
func startsNewWord(runes []rune, i int) bool {
	previous := runes[i-1]
	current := runes[i]
	if !unicode.IsUpper(current) {
		return false
	}
	if unicode.IsLower(previous) || unicode.IsDigit(previous) {
		return true
	}
	nextIsLower := i+1 < len(runes) && unicode.IsLower(runes[i+1])
	return unicode.IsUpper(previous) && nextIsLower
}

func TestSplitWords(t *testing.T) {
	cases := map[string][]string{
		"awsBackendID":   {"aws", "backend", "id"},
		"aws_backend_id": {"aws", "backend", "id"},
		"IDName":         {"id", "name"},
		"ParseSchemaID":  {"parse", "schema", "id"},
		"s3Client":       {"s3", "client"},
	}
	for identifier, want := range cases {
		got := splitWords(identifier)
		if !slices.Equal(got, want) {
			t.Errorf("splitWords(%q) = %q, want %q", identifier, got, want)
		}
	}
}

func TestGoFindingsCatchesBannedDeclarations(t *testing.T) {
	source := []byte(`package instance

type Backend struct {
	Kind string ` + "`json:\"targetPort\"`" + `
}

func (b Backend) ShapeOf(provider string) {
	environments := 1
	_ = environments
}
`)
	findings, err := goFindings(source)
	if err != nil {
		t.Fatal(err)
	}

	var words []string
	for _, f := range findings {
		words = append(words, f.Word)
	}
	// The receiver (b Backend) only uses the type, so Backend counts once.
	want := []string{"backend", "kind", "target", "shape", "provider", "environments"}
	slices.Sort(words)
	slices.Sort(want)
	if !slices.Equal(words, want) {
		t.Errorf("found %q, want %q", words, want)
	}
}

func TestGoFindingsIgnoresUsesOfOtherPackagesNames(t *testing.T) {
	source := []byte(`package instance

import "reflect"

func describe(v any) reflect.Kind {
	return reflect.TypeOf(v).Kind()
}
`)
	findings, err := goFindings(source)
	if err != nil {
		t.Fatal(err)
	}
	if len(findings) > 0 {
		t.Errorf("found %v in uses of reflect.Kind, want none", findings)
	}
}

func TestTSFindingsCatchesBannedDeclarations(t *testing.T) {
	source := []byte(`export type BackendStatus = {
  id: string
  targetPort?: number
  release: string
}
`)
	var words []string
	for _, f := range tsFindings(source) {
		words = append(words, f.Word)
	}
	want := []string{"backend", "target"}
	if !slices.Equal(words, want) {
		t.Errorf("found %q, want %q", words, want)
	}
}

func TestRemoveAllowedKeepsOtherWords(t *testing.T) {
	findings := []finding{
		{Identifier: "LocationPayload", Word: "payload"},
		{Identifier: "BackendID", Word: "backend"},
	}
	kept := removeAllowed(findings, allowedFor("src/engine/model/schema.go"))
	if len(kept) != 1 || kept[0].Word != "backend" {
		t.Errorf("kept %v, want only the backend finding", kept)
	}
}
