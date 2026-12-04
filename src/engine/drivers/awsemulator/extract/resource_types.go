package extract

import (
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
)

// Where the release's CloudFormation decides resource types: which it
// recognises (resource_types.rs), and which it creates in the services that
// own them (the provisioner and provisioning modules). A recognised type
// those modules don't name is left declared-only: the deploy succeeds and
// nothing is created.
const cloudFormationState = "services/service-com-amazonaws-cloudformation-cloudformation/src/state"

var (
	recognisedFile = filepath.Join(cloudFormationState, "resource_types.rs")
	// dispatchFile holds provisioner_for, which matches each type the release
	// creates, mostly by constants defined elsewhere under cloudFormationState.
	dispatchFile = filepath.Join(cloudFormationState, "provisioner.rs")
	// provisioningPaths are files and folders naming the types the release creates.
	provisioningPaths = []string{
		filepath.Join(cloudFormationState, "provisioner.rs"),
		filepath.Join(cloudFormationState, "provisioner"),
		filepath.Join(cloudFormationState, "provisioning.rs"),
		filepath.Join(cloudFormationState, "provisioning"),
	}
)

// CloudFormationPaths are the paths under the source the resource types are
// read from, for checking out: all of cloudFormationState, since the type
// constants provisioner_for matches are defined throughout it.
func CloudFormationPaths() []string {
	return []string{cloudFormationState}
}

// customResource is the one resource type every custom resource is.
const customResource = "AWS::CloudFormation::CustomResource"

var (
	// typeLiteral is a resource type written as a Rust string: "AWS::S3::Bucket".
	typeLiteral = regexp.MustCompile(`"(AWS::[A-Za-z0-9]+::[A-Za-z0-9]+)"`)
	// awsResourceTypes is the list of AWS types the release recognises.
	awsResourceTypes = regexp.MustCompile(`(?s)AWS_RESOURCE_TYPES: &\[&str\] = &\[(.*?)\];`)
	// builtInList is the list of types CloudFormation serves itself.
	builtInList = regexp.MustCompile(`BUILT_IN_RESOURCE_TYPES: &\[&str\] = &\[([^\]]*)\]`)
	// stringConst is a string constant: const CDK_METADATA: &str = "AWS::CDK::Metadata";
	stringConst = regexp.MustCompile(`const ([A-Z0-9_]+): &str = "([^"]*)"`)
	// provisionerFor is provisioner_for, up to its closing brace at the start of a line.
	provisionerFor = regexp.MustCompile(`(?s)fn provisioner_for\(.*?\n\}`)
	// constantName is a Rust constant's name, such as EVENTS_EVENT_BUS (after
	// any module path: event_bridge::EVENTS_EVENT_BUS).
	constantName = regexp.MustCompile(`\b[A-Z][A-Z0-9_]*\b`)
	// customIssue is an issue title about custom resources.
	customIssue = regexp.MustCompile(`(?i)custom resource|custom::|custom_resources|customresource`)
)

// Notes for each way a release treats a resource type.
const (
	builtInNotes      = "CloudFormation serves it itself."
	provisionedNotes  = "CloudFormation creates it in the service that owns it."
	declaredOnlyNotes = "Accepted, but nothing is created: the release leaves it declared-only."
	customNotes       = "CloudFormation sends each request to the resource's provider; whether it completes depends on the provider."
)

// readResourceTypes reads the release's resource-type coverage (rule 14).
// It returns nil when the source has no CloudFormation to read.
func readResourceTypes(source string, issues []issueSummary) ([]catalog.ResourceTypeCoverage, error) {
	recognisedSource, err := os.ReadFile(filepath.Join(source, recognisedFile)) //nolint:gosec // a file in the source checkout being extracted
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	recognised := map[string]bool{}
	if list := awsResourceTypes.FindStringSubmatch(string(recognisedSource)); list != nil {
		recognised = literals(list[1])
	}
	builtIn := builtInTypes(string(recognisedSource))

	provisioned := map[string]bool{}
	for _, path := range provisioningPaths {
		found, err := literalsUnder(filepath.Join(source, path))
		if err != nil {
			return nil, err
		}
		maps.Copy(provisioned, found)
	}
	dispatched, err := dispatchedTypes(source)
	if err != nil {
		return nil, err
	}
	maps.Copy(provisioned, dispatched)

	// Only types a template may declare: a type the provisioning code names
	// but the release doesn't recognise is refused before it is reached.
	all := map[string]bool{}
	maps.Copy(all, recognised)
	maps.Copy(all, builtIn)
	all[customResource] = true

	var coverage []catalog.ResourceTypeCoverage
	for _, name := range slices.Sorted(maps.Keys(all)) {
		entry := catalog.ResourceTypeCoverage{ResourceType: name}
		switch {
		case name == customResource:
			entry.Issues = issuesAbout(issues, func(title string) bool { return customIssue.MatchString(title) })
			entry.Notes = customNotes
			entry.Level = catalog.Works
			if len(entry.Issues) > 0 {
				entry.Level = catalog.Partial
			}
		case builtIn[name]:
			entry.Level = catalog.Works
			entry.Notes = builtInNotes
		case provisioned[name]:
			entry.Issues = issuesAbout(issues, func(title string) bool { return strings.Contains(title, name) })
			entry.Notes = provisionedNotes
			entry.Level = catalog.Works
			if len(entry.Issues) > 0 {
				entry.Level = catalog.Partial
			}
		default:
			entry.Level = catalog.None
			entry.Notes = declaredOnlyNotes
		}
		coverage = append(coverage, entry)
	}
	return coverage, nil
}

// literals returns the resource types written as strings in Rust source.
func literals(source string) map[string]bool {
	found := map[string]bool{}
	for _, match := range typeLiteral.FindAllStringSubmatch(source, -1) {
		found[match[1]] = true
	}
	return found
}

// literalsUnder returns the resource types written in a Rust file, or in
// every Rust file under a folder. A path that isn't there names none.
func literalsUnder(path string) (map[string]bool, error) {
	found := map[string]bool{}
	err := filepath.WalkDir(path, func(file string, entry fs.DirEntry, err error) error {
		if os.IsNotExist(err) {
			return nil
		}
		if err != nil {
			return err
		}
		if entry.IsDir() || filepath.Ext(file) != ".rs" {
			return nil
		}
		data, err := os.ReadFile(file) //nolint:gosec // a file in the source checkout being extracted
		if err != nil {
			return err
		}
		maps.Copy(found, literals(string(data)))
		return nil
	})
	return found, err
}

// builtInTypes reads BUILT_IN_RESOURCE_TYPES, whose entries are constants
// or strings.
func builtInTypes(source string) map[string]bool {
	constants := map[string]string{}
	for _, match := range stringConst.FindAllStringSubmatch(source, -1) {
		constants[match[1]] = match[2]
	}
	found := map[string]bool{}
	list := builtInList.FindStringSubmatch(source)
	if list == nil {
		return found
	}
	for entry := range strings.SplitSeq(list[1], ",") {
		entry = strings.TrimSpace(entry)
		if value, isConstant := constants[entry]; isConstant {
			found[value] = true
		} else if strings.HasPrefix(entry, `"`) {
			found[strings.Trim(entry, `"`)] = true
		}
	}
	return found
}

// issuesAbout returns the open CloudFormation issues whose title matches.
func issuesAbout(issues []issueSummary, matches func(title string) bool) []catalog.Issue {
	var found []catalog.Issue
	for _, issue := range issues {
		if strings.HasPrefix(issue.service, "cloudformation") && matches(issue.title) {
			found = append(found, catalog.Issue{ID: issue.id, Title: issue.title})
		}
	}
	return found
}

// SourcePaths are the paths of a release's source the extractor reads, as
// sparse-checkout patterns: the catalogued services' folders, the
// CloudFormation code that decides resource types, and the open issues.
func SourcePaths() []string {
	var paths []string
	for _, folder := range slices.Sorted(maps.Values(Folders)) {
		paths = append(paths, "/"+servicesDir+"/"+folder+"/")
	}
	for _, path := range CloudFormationPaths() {
		if filepath.Ext(path) == "" {
			path += "/"
		}
		paths = append(paths, "/"+filepath.ToSlash(path))
	}
	return append(paths, "/"+openIssuesDir+"/")
}

// dispatchedTypes returns the types provisioner_for matches by constant,
// each resolved through the constants defined under cloudFormationState.
// Without the file or the function, it returns none.
func dispatchedTypes(source string) (map[string]bool, error) {
	found := map[string]bool{}
	dispatch, err := os.ReadFile(filepath.Join(source, dispatchFile)) //nolint:gosec // a file in the source checkout being extracted
	if os.IsNotExist(err) {
		return found, nil
	}
	if err != nil {
		return nil, err
	}
	body := provisionerFor.Find(dispatch)
	if body == nil {
		return found, nil
	}
	constants, err := typeConstantsUnder(filepath.Join(source, cloudFormationState))
	if err != nil {
		return nil, err
	}
	for _, name := range constantName.FindAllString(string(body), -1) {
		for _, resourceType := range constants[name] {
			found[resourceType] = true
		}
	}
	return found, nil
}

// typeConstantsUnder returns the resource types each string constant names
// in every Rust file under a folder: const KMS_KEY: &str = "AWS::KMS::Key".
// A name defined twice keeps both values.
func typeConstantsUnder(path string) (map[string][]string, error) {
	constants := map[string][]string{}
	err := filepath.WalkDir(path, func(file string, entry fs.DirEntry, err error) error {
		if os.IsNotExist(err) {
			return nil
		}
		if err != nil {
			return err
		}
		if entry.IsDir() || filepath.Ext(file) != ".rs" {
			return nil
		}
		data, err := os.ReadFile(file) //nolint:gosec // a file in the source checkout being extracted
		if err != nil {
			return err
		}
		for _, match := range stringConst.FindAllStringSubmatch(string(data), -1) {
			if strings.HasPrefix(match[2], "AWS::") {
				constants[match[1]] = append(constants[match[1]], match[2])
			}
		}
		return nil
	})
	return constants, err
}
