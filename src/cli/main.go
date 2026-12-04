// Command slipwork runs AWS Emulator locally and prepares CDK apps to deploy into it.
package main

import (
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
	if err := newRootCmd().Execute(); err != nil {
		os.Exit(1)
	}
}

func newRootCmd() *cobra.Command {
	root := &cobra.Command{
		Use:          "slipwork",
		Short:        "Run AWS Emulator locally and prepare CDK apps to deploy into it",
		SilenceUsage: true,
	}
	root.AddCommand(
		newCdkCmd(),
		newUICmd(),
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
