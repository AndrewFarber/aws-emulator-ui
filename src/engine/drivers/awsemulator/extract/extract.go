// Package extract builds AWS Emulator catalogs from a release's own source:
// its Smithy models, its operation handlers, its known issues, and the
// fidelity test suite's manifest. `just catalog` runs it through
// slipwork-catalog; the catalogs it writes are committed and embedded.
//
// Levels come from the source alone:
//
//   - none: the handler is a scaffolded stub that answers 501, or the
//     operation isn't wired at all (listed in SKIPPED_STUBS.md);
//   - partial: the handler is implemented, but a known issue for the
//     operation is still open in this release;
//   - works: the handler is implemented, with no open issue.
//
// Verified needs fidelity test results per release, which aren't published;
// Tests counts the tests that call each operation, as evidence.
package extract

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	awscloud "github.com/AndrewFarber/slipwork/src/engine/clouds/aws"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/model"
	"github.com/AndrewFarber/slipwork/src/engine/model/smithy"
)

// Folders maps each service slipwork catalogs to its folder under the
// source's services/. Only these folders need checking out.
var Folders = map[model.ServiceID]string{
	"acm":                     "service-com-amazonaws-acm-certificatemanager",
	"apigatewayv2":            "service-com-amazonaws-apigatewayv2-apigatewayv2",
	"cloudformation":          "service-com-amazonaws-cloudformation-cloudformation",
	"cloudfront":              "service-com-amazonaws-cloudfront-cloudfront2020-05-31",
	"cloudfrontkeyvaluestore": "service-com-amazonaws-cloudfrontkeyvaluestore-cloudfrontkeyvaluestore",
	"cloudtrail":              "service-com-amazonaws-cloudtrail-cloudtrail-20131101",
	"cloudwatch":              "service-com-amazonaws-cloudwatch-graniteserviceversion20100801",
	"cloudwatchlogs":          "service-com-amazonaws-cloudwatchlogs-logs-20140328",
	"cognitoidentityprovider": "service-com-amazonaws-cognitoidentityprovider-awscognitoidentityproviderservice",
	"ec2":                     "service-com-amazonaws-ec2-amazonec2",
	"ecr":                     "service-com-amazonaws-ecr-amazonec2containerregistry-v20150921",
	"eventbridge":             "service-com-amazonaws-eventbridge-awsevents",
	"iam":                     "service-com-amazonaws-iam-awsidentitymanagementv20100508",
	"kms":                     "service-com-amazonaws-kms-trentservice",
	"lambda":                  "service-com-amazonaws-lambda-awsgirapiservice",
	"rds":                     "service-com-amazonaws-rds-amazonrdsv19",
	"route53":                 "service-com-amazonaws-route53-awsdnsv20130401",
	"s3":                      "service-com-amazonaws-s3-amazons3",
	"secretsmanager":          "service-com-amazonaws-secretsmanager-secretsmanager",
	"sesv2":                   "service-com-amazonaws-sesv2-simpleemailservice-v2",
	"sns":                     "service-com-amazonaws-sns-amazonsimplenotificationservice",
	"sqs":                     "service-com-amazonaws-sqs-amazonsqs",
	"ssm":                     "service-com-amazonaws-ssm-amazonssm",
	"sts":                     "service-com-amazonaws-sts-awssecuritytokenservicev20110615",
	"wafv2":                   "service-com-amazonaws-wafv2-awswaf-20190729",
	"xray":                    "service-com-amazonaws-xray-awsxray",
}

// Paths within the source and a service folder.
const (
	servicesDir     = "services"
	openIssuesDir   = "issues/things-that-do-not-work"
	modelDir        = "smithy-model"
	additionsPrefix = "local-additions"
	operationsDir   = "src/ops"
	skippedFile     = "SKIPPED_STUBS.md"
	stubMarker      = "SCAFFOLDED, NOT IMPLEMENTED"
	operationTag    = "//! @op "
	docLinePrefix   = "//!"
	skippedPrefix   = "// SKIPPED: "
	issueOperation  = "## Operation"
)

// Input says where a release's source is and what it is.
type Input struct {
	Release instance.Release
	// Source is a checkout of the release's tag: its services/ folders for
	// Folders, and its issues/.
	Source string
	// Commit is the commit the tag points at.
	Commit string
	// Manifest is the fidelity suite's manifest.jsonl; empty for none.
	Manifest string
	// Fidelity names the fidelity suite release the manifest is from.
	Fidelity string
}

// Result is one release's catalog and the models of its services.
type Result struct {
	Catalog catalog.Catalog
	Models  []model.Service
}

// Extract reads one release's source into its catalog.
func Extract(in Input) (Result, error) {
	tests, err := countTests(in.Manifest)
	if err != nil {
		return Result{}, err
	}
	issues, err := readOpenIssues(filepath.Join(in.Source, openIssuesDir))
	if err != nil {
		return Result{}, err
	}

	result := Result{Catalog: catalog.Catalog{
		Release:  in.Release,
		Source:   in.Commit,
		Fidelity: in.Fidelity,
	}}
	services := slices.Sorted(maps.Keys(Folders))
	for _, id := range services {
		folder := filepath.Join(in.Source, servicesDir, Folders[id])
		service, err := loadModel(folder)
		if err != nil {
			return Result{}, fmt.Errorf("%s: %w", id, err)
		}
		if service.ID != id {
			return Result{}, fmt.Errorf("%s: the model in %s is for %q", id, folder, service.ID)
		}
		coverage, err := serviceCoverage(folder, service, tests, issuesByOperation(issues, id))
		if err != nil {
			return Result{}, fmt.Errorf("%s: %w", id, err)
		}
		result.Catalog.Services = append(result.Catalog.Services, coverage)
		result.Models = append(result.Models, service)
	}

	result.Catalog.ResourceTypes, err = readResourceTypes(in.Source, issues)
	if err != nil {
		return Result{}, fmt.Errorf("resource types: %w", err)
	}
	return result, nil
}

// loadModel reads a service folder's Smithy model and its local additions:
// the release's own model, nothing else (rule 9). The additions are every
// local-additions*.json file, merged after the model in name order.
func loadModel(folder string) (model.Service, error) {
	dir := filepath.Join(folder, modelDir)
	entries, err := os.ReadDir(dir)
	if err != nil {
		return model.Service{}, fmt.Errorf("read the model: %w", err)
	}
	var documents [][]byte
	var additions [][]byte
	for _, entry := range entries {
		if entry.IsDir() || filepath.Ext(entry.Name()) != ".json" {
			continue
		}
		data, err := os.ReadFile(filepath.Join(dir, entry.Name())) //nolint:gosec // a model file in the source checkout being extracted
		if err != nil {
			return model.Service{}, err
		}
		if strings.HasPrefix(entry.Name(), additionsPrefix) {
			additions = append(additions, data)
			continue
		}
		documents = append(documents, data)
	}
	if len(documents) != 1 {
		return model.Service{}, fmt.Errorf("%s: want one model file besides %s*.json, found %d", dir, additionsPrefix, len(documents))
	}
	documents = append(documents, additions...)
	return smithy.Load(awscloud.Cloud, documents...)
}

// handler is what the source says about one operation's handler.
type handler struct {
	stub  bool
	notes string
}

func serviceCoverage(folder string, service model.Service, tests map[string]int, issues map[string][]catalog.Issue) (catalog.ServiceCoverage, error) {
	opsDir := filepath.Join(folder, operationsDir)
	handlers, err := readHandlers(opsDir)
	if err != nil {
		return catalog.ServiceCoverage{}, err
	}
	skipped, err := readSkipped(filepath.Join(opsDir, skippedFile))
	if err != nil {
		return catalog.ServiceCoverage{}, err
	}

	coverage := catalog.ServiceCoverage{Service: service.ID, Name: service.Name}
	for _, operation := range service.Operations {
		entry := catalog.Coverage{
			Operation: operation.Name,
			Tests:     tests[string(service.ID)+":"+operation.Name],
			Issues:    issues[operation.Name],
		}
		h, implemented := handlers[operation.Name]
		reason, isSkipped := skipped[operation.Name]
		switch {
		case implemented && h.stub:
			entry.Level = catalog.None
			entry.Notes = h.notes
		case implemented && len(entry.Issues) > 0:
			entry.Level = catalog.Partial
			entry.Notes = h.notes
		case implemented:
			entry.Level = catalog.Works
			entry.Notes = h.notes
		case isSkipped:
			entry.Level = catalog.None
			entry.Notes = "Not wired: the emulator has no handler for it. " + reason
		default:
			entry.Level = catalog.None
			entry.Notes = "The emulator's source has no handler for it."
		}
		coverage.Operations = append(coverage.Operations, entry)
		delete(handlers, operation.Name)
	}
	if len(handlers) > 0 {
		extra := slices.Sorted(maps.Keys(handlers))
		return catalog.ServiceCoverage{}, fmt.Errorf("handlers for operations the model doesn't have: %s", strings.Join(extra, ", "))
	}
	return coverage, nil
}

// readHandlers reads each operation handler's header comment:
//
//	//! @op GetBucketCors
//	//! Returns the CORS configuration ...
//	//!
//
// A stub's comment says SCAFFOLDED, NOT IMPLEMENTED.
func readHandlers(dir string) (map[string]handler, error) {
	files, err := filepath.Glob(filepath.Join(dir, "*.rs"))
	if err != nil {
		return nil, err
	}
	handlers := map[string]handler{}
	for _, file := range files {
		name, h, err := readHandler(file)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", file, err)
		}
		if name == "" {
			continue
		}
		if _, twice := handlers[name]; twice {
			return nil, fmt.Errorf("%s: a second handler for %s", file, name)
		}
		handlers[name] = h
	}
	return handlers, nil
}

func readHandler(file string) (string, handler, error) {
	f, err := os.Open(file) //nolint:gosec // a handler file in the source checkout being extracted
	if err != nil {
		return "", handler{}, err
	}
	defer func() { _ = f.Close() }() // read only: nothing to flush

	scanner := bufio.NewScanner(f)
	scanner.Buffer(make([]byte, 64*1024), 1024*1024)
	name := ""
	var notes []string
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if name == "" {
			if operation, found := strings.CutPrefix(line, operationTag); found {
				name = strings.TrimSpace(operation)
			}
			continue
		}
		text, isDoc := strings.CutPrefix(line, docLinePrefix)
		text = strings.TrimSpace(text)
		if isDoc && text == "" && len(notes) == 0 {
			continue // blank lines before the first paragraph
		}
		if !isDoc || text == "" {
			break
		}
		notes = append(notes, text)
	}
	if err := scanner.Err(); err != nil {
		return "", handler{}, err
	}
	joined := strings.Join(notes, " ")
	if strings.Contains(joined, stubMarker) {
		return name, handler{stub: true, notes: stubNotes}, nil
	}
	return name, handler{notes: summary(joined)}, nil
}

var (
	// implementedPrefix starts some handler comments: "IMPLEMENTED: records ...".
	implementedPrefix = regexp.MustCompile(`^IMPLEMENTED:\s*`)
	// docLinks are rustdoc links, such as [`crate::state::X`], kept as code.
	docLinks = regexp.MustCompile("\\[(`[^`\\]]*`)\\]")
	// codeAsides are asides naming the emulator's own code, such as
	// "(`crate::state::NO_SUCH_TAG_SET_MESSAGE`)" or "(see `crate::x`)".
	codeAsides = regexp.MustCompile("\\s*\\((see )?`crate::[^`]*`\\)")
	// sentenceEnd ends a sentence: a full stop before a space and a capital
	// letter or a backquote.
	sentenceEnd = regexp.MustCompile("\\.\\s+[A-Z`]")
)

// summary is the first sentence of a handler's comment, for people using
// the emulator rather than writing it.
func summary(comment string) string {
	text := withoutAuthorNotes(comment)
	text = implementedPrefix.ReplaceAllString(text, "")
	text = docLinks.ReplaceAllString(text, "$1")
	text = codeAsides.ReplaceAllString(text, "")
	if end := sentenceEnd.FindStringIndex(text); end != nil {
		text = text[:end[0]+1]
	}
	if text == "" {
		return ""
	}
	return strings.ToUpper(text[:1]) + text[1:]
}

// stubNotes describe a scaffolded stub, in place of its comment, which
// speaks to the emulator's authors.
const stubNotes = "A scaffolded stub: the emulator answers 501 NotImplemented."

// authorNotes are the sentences in a handler's comment meant for the
// emulator's authors, such as "Implemented here — this is the ONLY file to
// touch for this operation."
var authorNotes = regexp.MustCompile(`\s*Implement(ed)? (it )?here[^.]*\.`)

func withoutAuthorNotes(notes string) string {
	return strings.TrimSpace(authorNotes.ReplaceAllString(notes, ""))
}

// readSkipped reads SKIPPED_STUBS.md: operations the generator left
// unwired, one per line, "// SKIPPED: Name — reason".
func readSkipped(file string) (map[string]string, error) {
	data, err := os.ReadFile(file) //nolint:gosec // SKIPPED_STUBS.md in the source checkout being extracted
	if errors.Is(err, fs.ErrNotExist) {
		return map[string]string{}, nil
	}
	if err != nil {
		return nil, err
	}
	skipped := map[string]string{}
	for line := range strings.Lines(string(data)) {
		rest, found := strings.CutPrefix(strings.TrimSpace(line), skippedPrefix)
		if !found {
			continue
		}
		name, reason, _ := strings.Cut(rest, " — ")
		skipped[strings.TrimSpace(name)] = sentence(reason)
	}
	return skipped, nil
}

// sentence capitalizes a reason and ends it with a full stop.
func sentence(text string) string {
	text = strings.TrimSpace(text)
	if text == "" {
		return ""
	}
	text = strings.ToUpper(text[:1]) + text[1:]
	if !strings.HasSuffix(text, ".") {
		text += "."
	}
	return text
}

// issueTitle is an issue's title line: "# s3: GetObject ignores Range (1 cause)".
// An issue across services names them all: "# cloudformation__s3: …".
var issueTitle = regexp.MustCompile(`^# ([a-z0-9_-]+): (.+)$`)

// issueSummary is one open issue: its file, the service its title names,
// its title, and the operations it names.
type issueSummary struct {
	id         string
	service    string
	title      string
	operations []string
}

// readOpenIssues reads the issues still open in the release. An issue names
// its service in its title and its operations in an "## Operation" section,
// separated by " / " or ", ". Issues without such a title are skipped.
func readOpenIssues(dir string) ([]issueSummary, error) {
	files, err := filepath.Glob(filepath.Join(dir, "*.md"))
	if err != nil {
		return nil, err
	}
	var issues []issueSummary
	for _, file := range files {
		service, title, operations, err := readIssue(file)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", file, err)
		}
		if title == "" {
			continue
		}
		issues = append(issues, issueSummary{
			id:         filepath.Base(file),
			service:    string(service),
			title:      title,
			operations: operations,
		})
	}
	return issues, nil
}

// issuesByOperation returns one service's open issues, by operation.
func issuesByOperation(issues []issueSummary, service model.ServiceID) map[string][]catalog.Issue {
	byOperation := map[string][]catalog.Issue{}
	for _, issue := range issues {
		if issue.service != string(service) {
			continue
		}
		for _, operation := range issue.operations {
			byOperation[operation] = append(byOperation[operation], catalog.Issue{ID: issue.id, Title: issue.title})
		}
	}
	return byOperation
}

func readIssue(file string) (model.ServiceID, string, []string, error) {
	data, err := os.ReadFile(file) //nolint:gosec // an issue file in the source checkout being extracted
	if err != nil {
		return "", "", nil, err
	}
	var service model.ServiceID
	var title string
	var operations []string
	inOperation := false
	for line := range strings.Lines(string(data)) {
		line = strings.TrimSpace(line)
		if match := issueTitle.FindStringSubmatch(line); match != nil && title == "" {
			service = model.ServiceID(match[1])
			title = match[2]
			continue
		}
		if line == issueOperation {
			inOperation = true
			continue
		}
		if inOperation && line != "" {
			for _, name := range strings.FieldsFunc(line, func(r rune) bool { return r == '/' || r == ',' }) {
				operations = append(operations, strings.TrimSpace(name))
			}
			break
		}
	}
	return service, title, operations, nil
}

// manifestEntry is one line of the fidelity suite's manifest.
type manifestEntry struct {
	Operations []string `json:"operations"`
}

// countTests counts the fidelity tests that call each operation, keyed
// "s3:GetObject" as the manifest names them.
func countTests(manifest string) (map[string]int, error) {
	counts := map[string]int{}
	if manifest == "" {
		return counts, nil
	}
	f, err := os.Open(manifest) //nolint:gosec // the manifest the caller downloaded
	if err != nil {
		return nil, fmt.Errorf("read the fidelity manifest: %w", err)
	}
	defer func() { _ = f.Close() }() // read only: nothing to flush

	scanner := bufio.NewScanner(f)
	scanner.Buffer(make([]byte, 64*1024), 4*1024*1024)
	for line := 1; scanner.Scan(); line++ {
		if strings.TrimSpace(scanner.Text()) == "" {
			continue
		}
		var entry manifestEntry
		if err := json.Unmarshal(scanner.Bytes(), &entry); err != nil {
			return nil, fmt.Errorf("fidelity manifest line %d: %w", line, err)
		}
		for _, operation := range slices.Compact(slices.Sorted(slices.Values(entry.Operations))) {
			counts[operation]++
		}
	}
	return counts, scanner.Err()
}
