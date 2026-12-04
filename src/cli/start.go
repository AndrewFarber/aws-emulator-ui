package main

import (
	"context"
	"fmt"
	"io"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/spf13/cobra"

	"github.com/AndrewFarber/slipwork/src/engine/drivers/awsemulator"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
)

// stopTimeout bounds stopping the instance when the command ends.
const stopTimeout = 30 * time.Second

// pollInterval is how often start checks the instance's process and health.
const pollInterval = 250 * time.Millisecond

func newStartCmd() *cobra.Command {
	var port int
	var emulatorBin string
	cmd := &cobra.Command{
		Use:   "start",
		Short: "Run an AWS Emulator instance until Ctrl-C",
		Long: `Run an AWS Emulator instance in the foreground, with telemetry off. Its log
goes to stdout; slipwork's own messages go to stderr.

The instance is managed by this command: Ctrl-C stops it, and so does closing
the terminal. Other slipwork commands, and the app, see it as external and
never stop it. If it exits on its own, this command fails.

It refuses a port that anything already listens on.`,
		Args: noArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			ctx, stop := signal.NotifyContext(cmd.Context(), os.Interrupt, syscall.SIGTERM, syscall.SIGHUP)
			defer stop()

			registry := newRegistry(emulatorBin)
			started, err := registry.Start(ctx, awsemulator.Product, instance.Spec{Port: port})
			if err != nil {
				return err
			}
			messages := cmd.ErrOrStderr()
			fmt.Fprintf(messages, "slipwork: started %s; Ctrl-C stops it\n", started.ID())

			runErr := followUntilDone(ctx, started, cmd.OutOrStdout(), messages)

			stopCtx, cancel := context.WithTimeout(context.Background(), stopTimeout)
			defer cancel()
			if err := registry.Shutdown(stopCtx); err != nil {
				return fmt.Errorf("stop %s: %w", started.ID(), err)
			}
			fmt.Fprintf(messages, "slipwork: stopped %s\n", started.ID())
			return runErr
		},
	}
	cmd.Flags().IntVarP(&port, "port", "p", 9297, "port to run the instance on")
	cmd.Flags().StringVar(&emulatorBin, "aws-emulator-bin", "", "aws-emulator binary to run (default: aws-emulator on PATH)")
	return cmd
}

// followUntilDone copies the instance's log to out and reports when it is
// ready, until ctx is done (nil) or the instance exits on its own (an error).
func followUntilDone(ctx context.Context, started instance.Instance, out, messages io.Writer) error {
	logs := started.Logs()
	seq := int64(-1)
	ready := false
	ticker := time.NewTicker(pollInterval)
	defer ticker.Stop()

	for {
		lines, more := logs.Since(seq)
		for _, line := range lines {
			fmt.Fprintln(out, line.Text)
			seq = line.Seq
		}

		status := started.Status(ctx)
		if status.Process != nil && !status.Process.Active() {
			return fmt.Errorf("%s exited on its own: %s", started.ID(), status.Process.Error)
		}
		if status.Healthy && !ready {
			ready = true
			fmt.Fprintf(messages, "slipwork: %s is ready at %s (%s)\n", started.ID(), status.Endpoint, releaseText(status))
		}

		select {
		case <-ctx.Done():
			return nil
		case <-more:
		case <-ticker.C:
		}
	}
}
