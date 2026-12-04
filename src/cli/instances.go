package main

import (
	"encoding/json"
	"fmt"
	"io"
	"text/tabwriter"

	"github.com/spf13/cobra"

	"github.com/AndrewFarber/slipwork/src/engine/instance"
)

func newInstancesCmd() *cobra.Command {
	var asJSON bool
	cmd := &cobra.Command{
		Use:   "instances",
		Short: "List the emulator instances running on this machine",
		Long: `List the instances found on this machine, from their run folders
(~/.aws/emulator/<port>), with their release and health.

Every instance shows as external: this command didn't start it. An instance
started by another program, or by ` + "`slipwork start`" + ` in another terminal, is
never stopped from here. The run folder doesn't record the version, so its
release is assumed to be the newest one slipwork has a catalog for.`,
		Args: noArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			ctx := cmd.Context()
			registry := newRegistry("")
			if err := registry.Discover(ctx); err != nil {
				fmt.Fprintf(cmd.ErrOrStderr(), "warning: %v\n", err)
			}
			catalogs := newCatalogs()
			statuses := registry.List(ctx)
			for i, status := range statuses {
				statuses[i] = catalogs.Resolve(status)
			}

			if asJSON {
				return writeJSON(cmd.OutOrStdout(), statuses)
			}
			if len(statuses) == 0 {
				fmt.Fprintln(cmd.OutOrStdout(), "No instances found. Start one with `slipwork start`.")
				return nil
			}
			return writeInstanceTable(cmd.OutOrStdout(), statuses)
		},
	}
	cmd.Flags().BoolVar(&asJSON, "json", false, "print the instances as JSON")
	return cmd
}

// writeInstanceTable prints one row per instance.
func writeInstanceTable(out io.Writer, statuses []instance.Status) error {
	table := tabwriter.NewWriter(out, 0, 0, 2, ' ', 0)
	fmt.Fprintln(table, "ID\tPRODUCT\tRELEASE\tHEALTH\tOWNERSHIP")
	for _, status := range statuses {
		fmt.Fprintf(table, "%s\t%s\t%s\t%s\t%s\n",
			status.ID, status.Product, releaseText(status), healthText(status), status.Ownership)
	}
	return table.Flush()
}

// releaseText shows a release, or its basis when there is none to show.
func releaseText(status instance.Status) string {
	release := status.Release.String()
	if release == "" {
		return string(status.ReleaseBasis)
	}
	if status.ReleaseBasis != instance.Known {
		return release + " (" + string(status.ReleaseBasis) + ")"
	}
	return release
}

func healthText(status instance.Status) string {
	if status.Healthy {
		return "ok"
	}
	return "down"
}

// writeJSON prints v as indented JSON.
func writeJSON(out io.Writer, v any) error {
	encoder := json.NewEncoder(out)
	encoder.SetIndent("", "  ")
	return encoder.Encode(v)
}
