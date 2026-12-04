package main

import (
	"context"
	"fmt"
	"io"
	"maps"
	"os"
	"slices"
	"text/tabwriter"
	"unicode/utf8"

	"github.com/spf13/cobra"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	"github.com/AndrewFarber/slipwork/src/engine/cdk"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
)

// CheckReport is what `slipwork cdk check --json` prints.
type CheckReport struct {
	Release      instance.Release      `json:"release"`
	ReleaseBasis instance.ReleaseBasis `json:"releaseBasis"`
	// Instance is the instance whose release was checked; empty when none
	// was running and the newest catalogued release was assumed.
	Instance  instance.ID           `json:"instance,omitempty"`
	Resources []cdk.CheckedResource `json:"resources"`
}

func newCdkCheckCmd() *cobra.Command {
	var choice string
	var asJSON, all bool
	cmd := &cobra.Command{
		Use:   "check <cdk.out>",
		Short: "Report what a CDK app needs that the emulator's release doesn't cover",
		Long: `Check every resource in a synthesized cloud assembly (nested stacks included)
against the release an instance runs, and report the ones it doesn't fully
cover:

  none     the release accepts the type but creates nothing, or refuses it
  partial  the release creates it, but a known issue about it is still open;
           custom resources (Custom::*) are partial while issues about them are
  unknown  slipwork has no catalog for the release

The levels come from the release's own CloudFormation source and open issues.
The instance is --instance (an ID such as aws-emulator:9297, or a port), else
$SLIPWORK_INSTANCE, else the only running instance; with none running, the
newest release slipwork has a catalog for is checked, and shown as assumed.

Custom resources can be removed for deploying with ` + "`slipwork cdk strip`" + `.

Exit codes: 0 everything is covered, 1 error, 2 bad usage, 3 something isn't.`,
		Args: cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			catalogs := newCatalogs()
			report, err := checkRelease(cmd.Context(), catalogs, choice)
			if err != nil {
				return err
			}
			report.Resources, err = cdk.CheckAssembly(args[0], func(resourceType string) catalog.ResourceTypeCoverage {
				return catalogs.ResourceType(report.Release, resourceType)
			})
			if err != nil {
				return err
			}

			if asJSON {
				if err := writeJSON(cmd.OutOrStdout(), report); err != nil {
					return err
				}
			} else {
				writeCheckReport(cmd.OutOrStdout(), args[0], report, all)
			}
			if !fullyCovered(report.Resources) {
				return unsupportedError(fmt.Errorf("the release doesn't fully cover %s", args[0]))
			}
			return nil
		},
	}
	cmd.Flags().StringVar(&choice, "instance", "", "the instance whose release to check: an ID such as aws-emulator:9297, or a port")
	cmd.Flags().BoolVar(&asJSON, "json", false, "print the report as JSON")
	cmd.Flags().BoolVar(&all, "all", false, "list covered resources too")
	return cmd
}

// checkRelease picks the release to check: a named instance's, else the only
// running instance's, else the newest catalogued release, assumed.
func checkRelease(ctx context.Context, catalogs *catalog.Store, choice string) (CheckReport, error) {
	registry := newRegistry("")
	if choice == "" && os.Getenv(instanceEnv) == "" {
		if err := registry.Discover(ctx); err != nil {
			return CheckReport{}, fmt.Errorf("find instances: %w", err)
		}
		running := 0
		for _, status := range registry.List(ctx) {
			if status.Healthy {
				running++
			}
		}
		if running == 0 {
			status := catalogs.Resolve(instance.Status{Product: newRegistryProduct(registry), ReleaseBasis: instance.Unknown})
			return CheckReport{Release: status.Release, ReleaseBasis: status.ReleaseBasis}, nil
		}
	}
	chosen, err := pickInstance(ctx, registry, choice)
	if err != nil {
		return CheckReport{}, err
	}
	status := catalogs.Resolve(chosen.Status(ctx))
	return CheckReport{Release: status.Release, ReleaseBasis: status.ReleaseBasis, Instance: status.ID}, nil
}

// newRegistryProduct is the product the CLI's registry knows: the CLI has
// one driver, so its product is the one to assume a release of.
func newRegistryProduct(registry *instance.Registry) instance.Product {
	products := registry.Products()
	if len(products) == 0 {
		return ""
	}
	return products[0].Product
}

func fullyCovered(resources []cdk.CheckedResource) bool {
	for _, resource := range resources {
		level := resource.Coverage.Level
		if level != catalog.Works && level != catalog.Verified {
			return false
		}
	}
	return true
}

// customResourceType is the resource type every custom resource is looked up as.
const customResourceType = "AWS::CloudFormation::CustomResource"

// writeCheckReport prints, in order: the custom resources, which depend on
// their providers; the resources the release won't create; and the other
// resource types with known issues open, one line per type. With all, every
// resource follows.
func writeCheckReport(out io.Writer, assembly string, report CheckReport, all bool) {
	against := releaseText(instance.Status{Release: report.Release, ReleaseBasis: report.ReleaseBasis})
	if report.Instance != "" {
		against += ", the release of " + string(report.Instance)
	} else if report.ReleaseBasis == instance.Assumed {
		against += ": no instance is running"
	}
	fmt.Fprintf(out, "%s against %s\n", assembly, against)

	var customs, notCreated []cdk.CheckedResource
	byType := map[string][]cdk.CheckedResource{}
	counts := map[catalog.Level]int{}
	for _, resource := range report.Resources {
		counts[resource.Coverage.Level]++
		switch {
		case resource.Coverage.ResourceType == customResourceType:
			customs = append(customs, resource)
		case resource.Coverage.Level == catalog.None:
			notCreated = append(notCreated, resource)
		case resource.Coverage.Level == catalog.Partial || resource.Coverage.Level == catalog.Unknown:
			byType[resource.Type] = append(byType[resource.Type], resource)
		default:
		}
	}

	if len(customs) > 0 {
		coverage := customs[0].Coverage
		fmt.Fprintf(out, "\nCustom resources (%d), %s: %s\n", len(customs), coverage.Level, coverage.Notes)
		writeIssues(out, coverage.Issues)
		writeResources(out, customs)
		fmt.Fprintln(out, "  `slipwork cdk strip` removes them, for deploying the rest.")
	}
	if len(notCreated) > 0 {
		fmt.Fprintf(out, "\nNot created (%d):\n", len(notCreated))
		table := tabwriter.NewWriter(out, 0, 0, 2, ' ', 0)
		for _, resource := range notCreated {
			fmt.Fprintf(table, "  %s\t%s\t%s\n", name(resource), resource.Type, resource.Coverage.Notes)
		}
		_ = table.Flush()
	}
	if len(byType) > 0 {
		fmt.Fprintln(out, "\nOther resource types with known issues open:")
		table := tabwriter.NewWriter(out, 0, 0, 2, ' ', 0)
		for _, resourceType := range slices.Sorted(maps.Keys(byType)) {
			resources := byType[resourceType]
			coverage := resources[0].Coverage
			fmt.Fprintf(table, "  %s\t%s\t%d in the app\t%s\n", coverage.Level, resourceType, len(resources), why(coverage))
		}
		_ = table.Flush()
	}
	if all {
		fmt.Fprintln(out, "\nEvery resource:")
		table := tabwriter.NewWriter(out, 0, 0, 2, ' ', 0)
		for _, resource := range report.Resources {
			fmt.Fprintf(table, "  %s\t%s\t%s\n", resource.Coverage.Level, name(resource), resource.Type)
		}
		_ = table.Flush()
	}

	fmt.Fprintf(out, "\n%d resources: %d none, %d partial, %d unknown, %d works.\n", len(report.Resources),
		counts[catalog.None], counts[catalog.Partial], counts[catalog.Unknown],
		counts[catalog.Works]+counts[catalog.Verified])
}

// writeIssues lists the newest few open issues. Issue IDs start with the
// time they were filed, so the newest sort last.
func writeIssues(out io.Writer, issues []catalog.Issue) {
	const shown = 5
	if len(issues) == 0 {
		return
	}
	newest := slices.Clone(issues)
	slices.Reverse(newest)
	fmt.Fprintf(out, "  %d known issues are open; the newest:\n", len(issues))
	for _, issue := range newest[:min(shown, len(newest))] {
		fmt.Fprintf(out, "  - %s\n", shorten(issue.Title))
	}
}

func writeResources(out io.Writer, resources []cdk.CheckedResource) {
	table := tabwriter.NewWriter(out, 0, 0, 2, ' ', 0)
	for _, resource := range resources {
		fmt.Fprintf(table, "  %s\t%s\n", name(resource), resource.Type)
	}
	_ = table.Flush()
}

// name is a resource's CDK path, else its template and logical ID.
func name(resource cdk.CheckedResource) string {
	if resource.Path != "" {
		return resource.Path
	}
	return resource.Template + ": " + resource.LogicalID
}

// why explains a level in one line: the open issues, or the notes.
func why(coverage catalog.ResourceTypeCoverage) string {
	switch {
	case len(coverage.Issues) == 1:
		return "1 open issue: " + shorten(coverage.Issues[0].Title)
	case len(coverage.Issues) > 1:
		return fmt.Sprintf("%d open issues, such as: %s", len(coverage.Issues), shorten(coverage.Issues[0].Title))
	case coverage.Level == catalog.Unknown:
		return "slipwork has no catalog of resource types for this release"
	default:
		return coverage.Notes
	}
}

// shorten cuts text to fit a line.
func shorten(text string) string {
	const width = 100
	if utf8.RuneCountInString(text) <= width {
		return text
	}
	return string([]rune(text)[:width-1]) + "…"
}
