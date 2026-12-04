package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/spf13/cobra"

	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/invoke"
	awsinvoke "github.com/AndrewFarber/slipwork/src/engine/invoke/aws"
	"github.com/AndrewFarber/slipwork/src/engine/model"
)

func newCallCmd() *cobra.Command {
	var choice string
	var asJSON bool
	cmd := &cobra.Command{
		Use:   "call <service> <operation> [input]",
		Short: "Call any operation on an instance",
		Long: `Call one operation of a service on an instance, and print its output as JSON.

The input is the operation's input as JSON, keyed by member name:

  slipwork call s3 CreateBucket '{"Bucket": "demo"}'
  slipwork call s3 PutBucketTagging @tagging.json
  slipwork call s3 ListBuckets

Use @file to read it from a file, or - to read it from stdin. Operations that
stream a body, such as S3's PutObject and GetObject, can't be called this way.

The instance is --instance (an ID such as aws-emulator:9297, or just a port),
else $SLIPWORK_INSTANCE, else the only running instance on this machine.

Exit codes: 0 success, 1 error, 2 bad usage, 3 the instance doesn't
implement the operation (it answered 501).`,
		Args: argsBetween(2, 3),
		RunE: func(cmd *cobra.Command, args []string) error {
			rawInput := ""
			if len(args) == 3 {
				rawInput = args[2]
			}
			input, err := readInput(rawInput, cmd.InOrStdin())
			if err != nil {
				return usageError(err)
			}

			ctx := cmd.Context()
			registry := newRegistry("")
			callee, err := pickInstance(ctx, registry, choice)
			if err != nil {
				return err
			}

			caller := invoke.NewCaller(registry, catalog.NewObservations(), awsinvoke.NewInvoker())
			call := invoke.Call{
				Instance:  callee.ID(),
				Service:   model.ServiceID(args[0]),
				Operation: args[1],
				Input:     input,
			}
			result, err := caller.Call(ctx, call)
			if err != nil {
				return describeCallError(err, call, callee)
			}

			if asJSON {
				return writeJSON(cmd.OutOrStdout(), result)
			}
			return writeIndentedJSON(cmd.OutOrStdout(), result.Output)
		},
	}
	cmd.Flags().StringVar(&choice, "instance", "", "the instance to call: an ID such as aws-emulator:9297, or a port")
	cmd.Flags().BoolVar(&asJSON, "json", false, "print the whole result: output, request ID and duration")
	return cmd
}

// readInput returns the operation's input from its argument: inline JSON,
// @file for a file, - for stdin, or nothing for no input.
func readInput(argument string, stdin io.Reader) (json.RawMessage, error) {
	var raw []byte
	var err error
	switch {
	case argument == "":
		return nil, nil
	case argument == "-":
		raw, err = io.ReadAll(stdin)
	case strings.HasPrefix(argument, "@"):
		raw, err = os.ReadFile(strings.TrimPrefix(argument, "@"))
	default:
		raw = []byte(argument)
	}
	if err != nil {
		return nil, fmt.Errorf("read the input: %w", err)
	}
	if !json.Valid(raw) {
		return nil, fmt.Errorf("the input isn't valid JSON: %s", strings.TrimSpace(string(raw)))
	}
	return raw, nil
}

// describeCallError explains a failed call, with exit code 3 when the
// instance doesn't implement the operation.
func describeCallError(err error, call invoke.Call, callee instance.Instance) error {
	var instanceErr *invoke.InstanceError
	if !errors.As(err, &instanceErr) {
		return err
	}

	if instanceErr.Unsupported() {
		release := callee.Release().String()
		if release == "" {
			release = string(callee.ID())
		}
		return unsupportedError(fmt.Errorf("%s %s isn't implemented by %s (501)", call.Service, call.Operation, release))
	}
	return fmt.Errorf("%s %s: %s (%s, HTTP %d)",
		call.Service, call.Operation, instanceErr.Message, instanceErr.Code, instanceErr.Status)
}

// writeIndentedJSON prints raw JSON with two-space indentation.
func writeIndentedJSON(out io.Writer, raw json.RawMessage) error {
	var indented bytes.Buffer
	if err := json.Indent(&indented, raw, "", "  "); err != nil {
		return fmt.Errorf("format the output: %w", err)
	}
	indented.WriteByte('\n')
	_, err := indented.WriteTo(out)
	return err
}
