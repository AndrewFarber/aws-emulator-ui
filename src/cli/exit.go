package main

import (
	"errors"
	"fmt"

	"github.com/spf13/cobra"
)

// Exit codes, as the CLI documents them.
const (
	exitOK          = 0
	exitError       = 1
	exitUsage       = 2
	exitUnsupported = 3
)

// codedError is an error with its own exit code.
type codedError struct {
	code int
	err  error
}

func (e *codedError) Error() string { return e.err.Error() }
func (e *codedError) Unwrap() error { return e.err }

// usageError marks err as bad usage: exit code 2.
func usageError(err error) error {
	return &codedError{code: exitUsage, err: err}
}

// unsupportedError marks err as an operation the instance doesn't
// implement: exit code 3.
func unsupportedError(err error) error {
	return &codedError{code: exitUnsupported, err: err}
}

// exitCode returns the process exit code for a command's error.
func exitCode(err error) int {
	if err == nil {
		return exitOK
	}
	var coded *codedError
	if errors.As(err, &coded) {
		return coded.code
	}
	return exitError
}

// argsBetween requires between minimum and maximum positional arguments; any
// other count is bad usage.
func argsBetween(minimum, maximum int) cobra.PositionalArgs {
	return func(_ *cobra.Command, args []string) error {
		if len(args) < minimum || len(args) > maximum {
			return usageError(fmt.Errorf("want %d to %d arguments, got %d", minimum, maximum, len(args)))
		}
		return nil
	}
}

// noArgs refuses any positional argument as bad usage.
func noArgs(_ *cobra.Command, args []string) error {
	if len(args) > 0 {
		return usageError(fmt.Errorf("unexpected argument %q", args[0]))
	}
	return nil
}
