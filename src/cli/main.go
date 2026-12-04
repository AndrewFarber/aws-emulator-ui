// Command slipwork runs AWS Emulator locally and prepares CDK apps to deploy into it.
package main

import (
	"context"
	"fmt"
	"os"
	"runtime/debug"

	"github.com/spf13/cobra"
)

// version is set at build time with -ldflags "-X main.version=..."; otherwise
// it comes from the module version (`go install ...@v1.2.3`), or is "dev".
var version = ""

func init() {
	if version != "" {
		return
	}
	version = "dev"
	if info, ok := debug.ReadBuildInfo(); ok && info.Main.Version != "" && info.Main.Version != "(devel)" {
		version = info.Main.Version
	}
}

func main() {
	os.Exit(run(newRootCmd()))
}

// run executes root and returns the exit code.
func run(root *cobra.Command) int {
	failed, err := root.ExecuteContextC(context.Background())
	if err != nil && failed == root {
		// The root command only picks a subcommand, so its own errors (an
		// unknown command) are bad usage.
		err = usageError(err)
	}
	return exitCode(err)
}

func newRootCmd() *cobra.Command {
	root := &cobra.Command{
		Use:          "slipwork",
		Short:        "Run AWS Emulator locally, call it, and prepare CDK apps to deploy into it",
		SilenceUsage: true,
	}
	root.SetFlagErrorFunc(func(_ *cobra.Command, err error) error {
		return usageError(err)
	})
	root.AddCommand(
		newInstancesCmd(),
		newStartCmd(),
		newCallCmd(),
		newServicesCmd(),
		newDescribeCmd(),
		newCdkCmd(),
		&cobra.Command{
			Use:   "version",
			Short: "Print the slipwork version",
			Args:  cobra.NoArgs,
			Run: func(cmd *cobra.Command, _ []string) {
				fmt.Fprintln(cmd.OutOrStdout(), version)
			},
		},
	)
	return root
}
