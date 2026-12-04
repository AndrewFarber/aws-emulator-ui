package main

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"strings"
	"text/tabwriter"

	"github.com/spf13/cobra"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	"github.com/AndrewFarber/slipwork/src/engine/drivers/awsemulator"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/model"
)

// newCatalogs returns the catalogs of every product the CLI knows.
func newCatalogs() *catalog.Store {
	return catalog.NewStore(map[instance.Product]fs.FS{
		awsemulator.Product: awsemulator.Catalogs(),
	})
}

func newServicesCmd() *cobra.Command {
	var choice string
	var asJSON bool
	cmd := &cobra.Command{
		Use:   "services",
		Short: "Show what an instance's release covers, service by service",
		Long: `Count each service's operations by coverage level, for the release an
instance runs:

  works    implemented, with no known issue open
  partial  implemented, with a known issue open
  none     a stub that answers 501, or not wired at all

The levels come from the release's own source. An external instance's release
can't be read, so it is assumed to be the newest release slipwork has a
catalog for, and shown as assumed.

The instance is --instance (an ID such as aws-emulator:9297, or just a port),
else $SLIPWORK_INSTANCE, else the only running instance on this machine.`,
		Args: noArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			ctx := cmd.Context()
			registry := newRegistry("")
			chosen, err := pickInstance(ctx, registry, choice)
			if err != nil {
				return err
			}
			catalogs := newCatalogs()
			status := catalogs.Resolve(chosen.Status(ctx))
			services := catalogs.ListServices(status, nil)

			if asJSON {
				return writeJSON(cmd.OutOrStdout(), services)
			}
			out := cmd.OutOrStdout()
			fmt.Fprintf(out, "%s runs %s\n\n", status.ID, releaseText(status))
			if len(services.Services) == 0 {
				fmt.Fprintln(out, "slipwork has no catalog for this release, so its coverage is unknown.")
				return nil
			}
			return writeServiceTable(out, services.Services)
		},
	}
	cmd.Flags().StringVar(&choice, "instance", "", "the instance: an ID such as aws-emulator:9297, or a port")
	cmd.Flags().BoolVar(&asJSON, "json", false, "print the services as JSON")
	return cmd
}

// writeServiceTable prints one row per service, with its counts by level.
func writeServiceTable(out io.Writer, services []catalog.ServiceSummary) error {
	table := tabwriter.NewWriter(out, 0, 0, 2, ' ', 0)
	fmt.Fprintln(table, "SERVICE\tNAME\tOPERATIONS\tWORKS\tPARTIAL\tNONE")
	for _, service := range services {
		fmt.Fprintf(table, "%s\t%s\t%d\t%d\t%d\t%d\n", service.Service, service.Name, service.Operations,
			service.Counts[catalog.Works], service.Counts[catalog.Partial], service.Counts[catalog.None])
	}
	return table.Flush()
}

func newDescribeCmd() *cobra.Command {
	var choice string
	var asJSON bool
	cmd := &cobra.Command{
		Use:   "describe <service> [operation]",
		Short: "Show a service's operations, or one operation, with their coverage",
		Long: `Show every operation of a service with its coverage level, fidelity test
count and open issues, for the release an instance runs:

  slipwork describe s3
  slipwork describe s3 PutBucketCors

With an operation, show its notes from the release's source, its open issues,
its documentation and its input members.

The instance is --instance (an ID such as aws-emulator:9297, or just a port),
else $SLIPWORK_INSTANCE, else the only running instance on this machine.`,
		Args: argsBetween(1, 2),
		RunE: func(cmd *cobra.Command, args []string) error {
			ctx := cmd.Context()
			registry := newRegistry("")
			chosen, err := pickInstance(ctx, registry, choice)
			if err != nil {
				return err
			}
			catalogs := newCatalogs()
			status := catalogs.Resolve(chosen.Status(ctx))
			service := model.ServiceID(args[0])
			description, err := catalogs.DescribeService(status, service, nil)
			if errors.Is(err, catalog.ErrUnknownService) {
				return usageError(err)
			}
			if err != nil {
				return err
			}

			out := cmd.OutOrStdout()
			if len(args) == 1 {
				if asJSON {
					return writeJSON(out, description)
				}
				fmt.Fprintf(out, "%s (%s) in %s\n\n", description.Name, description.Service, releaseText(status))
				return writeOperationTable(out, description.Operations)
			}

			operation, found := findOperation(description, args[1])
			if !found {
				return usageError(fmt.Errorf("%s has no operation %q: %w", service, args[1], catalog.ErrUnknownOperation))
			}
			if asJSON {
				return writeJSON(out, operation)
			}
			input, err := catalogs.Schemas(status.Release, service, []model.SchemaID{operation.Input})
			if err != nil {
				return err
			}
			writeOperation(out, status, operation, input)
			return nil
		},
	}
	cmd.Flags().StringVar(&choice, "instance", "", "the instance: an ID such as aws-emulator:9297, or a port")
	cmd.Flags().BoolVar(&asJSON, "json", false, "print the description as JSON")
	return cmd
}

func findOperation(description catalog.ServiceDescription, name string) (catalog.OperationDescription, bool) {
	for _, operation := range description.Operations {
		if operation.Name == name {
			return operation, true
		}
	}
	return catalog.OperationDescription{}, false
}

// writeOperationTable prints one row per operation.
func writeOperationTable(out io.Writer, operations []catalog.OperationDescription) error {
	table := tabwriter.NewWriter(out, 0, 0, 2, ' ', 0)
	fmt.Fprintln(table, "OPERATION\tLEVEL\tTESTS\tISSUES")
	for _, operation := range operations {
		fmt.Fprintf(table, "%s\t%s\t%d\t%d\n", operation.Name, operation.Coverage.Level,
			operation.Coverage.Tests, len(operation.Coverage.Issues))
	}
	return table.Flush()
}

// writeOperation prints one operation: its coverage and evidence, its
// documentation, and its input members. input starts with the input schema.
func writeOperation(out io.Writer, status instance.Status, operation catalog.OperationDescription, input []model.Schema) {
	coverage := operation.Coverage
	fmt.Fprintf(out, "%s in %s\n\n", operation.Name, releaseText(status))
	fmt.Fprintf(out, "Level:  %s\n", coverage.Level)
	fmt.Fprintf(out, "Tests:  %d fidelity tests call it\n", coverage.Tests)
	if coverage.Notes != "" {
		fmt.Fprintf(out, "Notes:  %s\n", coverage.Notes)
	}
	for _, refused := range coverage.Refused {
		fmt.Fprintf(out, "Refused: a %s %s (answered 501)\n", refused.Location, refused.Name)
	}
	if len(coverage.Issues) > 0 {
		fmt.Fprintf(out, "\nOpen issues:\n")
		for _, issue := range coverage.Issues {
			fmt.Fprintf(out, "  - %s\n    %s\n", issue.Title, issue.ID)
		}
	}
	if operation.Docs != "" {
		fmt.Fprintf(out, "\n%s\n", indent(operation.Docs))
	}
	if len(input) > 0 && len(input[0].Members) > 0 {
		fmt.Fprintf(out, "\nInput (%s):\n", input[0].ID)
		types := map[model.SchemaID]model.SchemaType{}
		for _, schema := range input {
			types[schema.ID] = schema.Type
		}
		table := tabwriter.NewWriter(out, 0, 0, 2, ' ', 0)
		for _, member := range input[0].Members {
			required := ""
			if member.Required {
				required = "required"
			}
			fmt.Fprintf(table, "  %s\t%s\t%s\t%s\n", member.Name, types[member.Schema], member.Location, required)
		}
		_ = table.Flush()
	}
}

// indent indents every line of text by two spaces, leaving blank lines empty.
func indent(text string) string {
	lines := strings.Split(text, "\n")
	for i, line := range lines {
		if line != "" {
			lines[i] = "  " + line
		}
	}
	return strings.Join(lines, "\n")
}
