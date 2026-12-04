package main

import (
	"fmt"
	"strings"

	"github.com/spf13/cobra"

	"github.com/AndrewFarber/slipwork/src/engine/cdk"
)

func newCdkCmd() *cobra.Command {
	cmd := &cobra.Command{
		Use:   "cdk",
		Short: "Prepare CDK apps for deploying into AWS Emulator",
	}
	cmd.AddCommand(newCdkStripCmd(), newCdkCheckCmd())
	return cmd
}

func newCdkStripCmd() *cobra.Command {
	var keep []string
	cmd := &cobra.Command{
		Use:   "strip <cdk.out> <dest>",
		Short: "Copy a cloud assembly without its custom resources",
		Long: `Copy a synthesized cloud assembly to <dest>, removing every custom resource
(Custom::* and AWS::CloudFormation::CustomResource), nested stacks included.

Stack Outputs that use a removed resource are dropped with a warning, and so
are parent-stack Outputs that read a dropped nested-stack Output. The command
fails, naming what blocks it and writing nothing, if:

  - another resource uses a removed resource's value (directly, or through a
    dropped nested-stack Output),
  - a dropped Output is exported (another stack may import it), or
  - a --keep ID names no custom resource (most likely a typo).

Keep the custom resource behind a blocker with --keep.`,
		Args: cobra.ExactArgs(2),
		RunE: func(cmd *cobra.Command, args []string) error {
			report, err := cdk.StripAssembly(args[0], args[1], keep)
			out, errOut := cmd.OutOrStdout(), cmd.ErrOrStderr()
			for _, b := range report.Blockers {
				reason := ""
				if b.Reason != "" {
					reason = " (" + b.Reason + ")"
				}
				fmt.Fprintf(errOut, "error   %s: %s%s uses %s; keep the custom resource behind it with --keep\n",
					b.Template, b.LogicalID, reason, strings.Join(b.Uses, ", "))
			}
			if err != nil {
				// Nothing was written (StripAssembly removes dst on error), so
				// don't list changes that didn't happen.
				return err
			}
			for _, s := range report.Stripped {
				fmt.Fprintf(out, "strip   %s: %s (%s)\n", s.Template, s.LogicalID, s.Type)
			}
			for _, k := range report.Kept {
				fmt.Fprintf(out, "keep    %s: %s (%s)\n", k.Template, k.LogicalID, k.Type)
			}
			for _, d := range report.Dropped {
				fmt.Fprintf(errOut, "warning %s: dropped output %s: it uses a stripped custom resource\n", d.Template, d.OutputID)
			}
			return nil
		},
	}
	cmd.Flags().StringArrayVar(&keep, "keep", nil, "keep the custom resource with this logical ID (repeatable)")
	return cmd
}
