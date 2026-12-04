package cdk

import (
	"cmp"
	"errors"
	"fmt"
	"path/filepath"
	"slices"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
)

// customResourceType is the one resource type every custom resource is
// (docs/ontology.md, Resource type).
const customResourceType = "AWS::CloudFormation::CustomResource"

// ErrNoTemplates means the folder holds no stack templates: it isn't a
// synthesized cloud assembly.
var ErrNoTemplates = errors.New("no stack templates (*.template.json)")

// CheckedResource is one resource of a cloud assembly, with how well a release
// covers its resource type.
type CheckedResource struct {
	// Template is the stack template, relative to the assembly.
	Template  string `json:"template"`
	LogicalID string `json:"logicalId"`
	// Path is the construct path the CDK recorded (aws:cdk:path), when it did.
	Path string `json:"path,omitempty"`
	// Type is the type the template declares, such as Custom::CDKBucketDeployment.
	Type     string                       `json:"type"`
	Coverage catalog.ResourceTypeCoverage `json:"coverage"`
}

// CheckAssembly lists every resource in an assembly's stack templates, nested
// stacks included, with coverage from coverageOf. Custom resources are all
// looked up as one resource type. Resources come least covered first.
func CheckAssembly(assembly string, coverageOf func(resourceType string) catalog.ResourceTypeCoverage) ([]CheckedResource, error) {
	templates, err := findTemplates(assembly)
	if err != nil {
		return nil, fmt.Errorf("find templates in %s: %w", assembly, err)
	}
	if len(templates) == 0 {
		return nil, fmt.Errorf("%s: %w", assembly, ErrNoTemplates)
	}

	var checked []CheckedResource
	for _, path := range templates {
		tpl, _, err := readTemplate(path)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", path, err)
		}
		rel, err := filepath.Rel(assembly, path)
		if err != nil {
			return nil, err
		}
		resources, _ := tpl["Resources"].(map[string]any)
		for logicalID, raw := range resources {
			resource, _ := raw.(map[string]any)
			declared, _ := resource["Type"].(string)
			lookup := declared
			if customType.MatchString(declared) {
				lookup = customResourceType
			}
			checked = append(checked, CheckedResource{
				Template:  filepath.ToSlash(rel),
				LogicalID: logicalID,
				Path:      cdkPath(resource),
				Type:      declared,
				Coverage:  coverageOf(lookup),
			})
		}
	}
	slices.SortFunc(checked, func(a, b CheckedResource) int {
		return cmp.Or(
			cmp.Compare(severity[a.Coverage.Level], severity[b.Coverage.Level]),
			cmp.Compare(a.Template, b.Template),
			cmp.Compare(a.LogicalID, b.LogicalID),
		)
	})
	return checked, nil
}

// severity orders levels from the least covered.
var severity = map[catalog.Level]int{
	catalog.None:     0,
	catalog.Partial:  1,
	catalog.Unknown:  2,
	catalog.Works:    3,
	catalog.Verified: 4,
}

// cdkPath is the construct path the CDK records in a resource's metadata.
func cdkPath(resource map[string]any) string {
	metadata, _ := resource["Metadata"].(map[string]any)
	path, _ := metadata["aws:cdk:path"].(string)
	return path
}
