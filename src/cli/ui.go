package main

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/spf13/cobra"

	"github.com/AndrewFarber/slipwork/internal/api"
	"github.com/AndrewFarber/slipwork/internal/web"
	"github.com/AndrewFarber/slipwork/src/engine/drivers/awsemulator"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
)

func newUICmd() *cobra.Command {
	var (
		port, emulatorPort int
		dev, startEmulator bool
		devHost, emuBin    string
	)
	cmd := &cobra.Command{
		Use:   "ui",
		Short: "Serve the web UI, and start and stop AWS Emulator from it",
		Long: `Serve the web UI on 127.0.0.1, for the emulator listening on --emulator-port.

The UI reads the emulator's run folder (~/.aws/emulator/<port>) for its
endpoint, keys and CA, and follows it if the emulator restarts.

The UI can start an emulator on that port (or use --start-emulator). An
emulator started by slipwork ui is tied to it: it stops when slipwork ui exits, and
on Linux even when slipwork ui is killed. slipwork ui never stops an emulator it
didn't start.

With --dev, only the API is served; run the Vite dev server (just dev-web),
which proxies /api/ here.`,
		Args: cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			dir, err := awsemulator.RunDir(emulatorPort)
			if err != nil {
				return err
			}
			hostPort := strconv.Itoa(port)
			addr := net.JoinHostPort("127.0.0.1", hostPort)
			hosts := []string{addr, "localhost:" + hostPort}
			var webFS fs.FS
			if dev {
				hosts = append(hosts, devHost)
			} else {
				webFS = web.FS()
			}

			ln, err := net.Listen("tcp", addr)
			if err != nil {
				return fmt.Errorf("listen on %s: %w", addr, err)
			}
			src := awsemulator.NewSource(dir)
			if emuBin == "" {
				emuBin = awsemulator.FindBinary()
			}
			proc := awsemulator.NewProcess(emuBin, emulatorPort, func(ctx context.Context) error {
				conn, err := src.Conn(ctx)
				if err != nil {
					return err
				}
				return conn.Healthy(ctx)
			})
			defer stopEmulator(cmd, proc)

			// Cancelled on shutdown, so streaming responses (logs) end too.
			base, cancelBase := context.WithCancel(context.Background())
			defer cancelBase()
			srv := &http.Server{
				Handler: api.New(api.Options{
					Emulator: src,
					Port:     emulatorPort,
					Process:  proc,
					Web:      webFS,
					Hosts:    hosts,
				}),
				ReadHeaderTimeout: 10 * time.Second,
				BaseContext:       func(net.Listener) context.Context { return base },
			}

			out := cmd.OutOrStdout()
			if dev {
				fmt.Fprintf(out, "slipwork ui: API on http://%s; open the Vite dev server at http://%s\n", addr, devHost)
			} else {
				fmt.Fprintf(out, "slipwork ui: http://%s\n", addr)
			}
			fmt.Fprintf(out, "emulator: port %d (%s)\n", emulatorPort, dir)
			if startEmulator {
				if err := proc.Start(); err != nil {
					fmt.Fprintf(cmd.ErrOrStderr(), "warning: emulator not started: %v\n", err)
				} else {
					fmt.Fprintf(out, "emulator: started (pid %d); it stops when slipwork ui does\n", proc.Status().PID)
				}
			}

			ctx, stop := signal.NotifyContext(cmd.Context(), os.Interrupt, syscall.SIGTERM)
			defer stop()
			errc := make(chan error, 1)
			go func() { errc <- srv.Serve(ln) }()
			select {
			case err := <-errc:
				return fmt.Errorf("serve: %w", err)
			case <-ctx.Done():
			}
			cancelBase()
			shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			if err := srv.Shutdown(shutdown); err != nil && !errors.Is(err, http.ErrServerClosed) {
				return fmt.Errorf("shut down: %w", err)
			}
			return nil
		},
	}
	cmd.Flags().IntVarP(&port, "port", "p", 9296, "port to serve the UI on (127.0.0.1 only)")
	cmd.Flags().IntVar(&emulatorPort, "emulator-port", 9297, "port of the AWS Emulator to manage")
	cmd.Flags().BoolVar(&dev, "dev", false, "serve only the API, for the Vite dev server")
	cmd.Flags().StringVar(&devHost, "dev-host", "localhost:5173", "host:port of the Vite dev server (with --dev)")
	cmd.Flags().BoolVar(&startEmulator, "start-emulator", false, "start an emulator on --emulator-port when the UI starts")
	cmd.Flags().StringVar(&emuBin, "emulator-bin", "", "aws-emulator binary to run (default: aws-emulator on PATH)")
	return cmd
}

// stopEmulator stops the emulator slipwork ui started, if it is running.
func stopEmulator(cmd *cobra.Command, proc *awsemulator.Process) {
	switch proc.Status().State {
	case instance.Starting, instance.Running, instance.Stopping:
	default:
		return
	}
	fmt.Fprintln(cmd.OutOrStdout(), "emulator: stopping")
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if err := proc.Stop(ctx); err != nil {
		fmt.Fprintf(cmd.ErrOrStderr(), "warning: stop emulator: %v\n", err)
	}
}
