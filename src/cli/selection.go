package main

import (
	"context"
	"fmt"
	"os"
	"strconv"
	"strings"

	"github.com/AndrewFarber/slipwork/src/engine/drivers/awsemulator"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
)

// instanceEnv names the environment variable that picks the instance when
// --instance isn't given.
const instanceEnv = "SLIPWORK_INSTANCE"

// newRegistry returns a registry with every driver the CLI knows.
// emulatorBin is the aws-emulator binary; empty means find it on PATH.
func newRegistry(emulatorBin string) *instance.Registry {
	return instance.NewRegistry(awsemulator.NewDriver(emulatorBin))
}

// pickInstance chooses the instance a command talks to, in this order:
//
//  1. choice, from --instance: an instance ID ("aws-emulator:9297") or a
//     port ("9297");
//  2. the SLIPWORK_INSTANCE environment variable, in the same forms;
//  3. the only healthy instance found on this machine.
//
// Otherwise it fails and names the instances it found.
func pickInstance(ctx context.Context, registry *instance.Registry, choice string) (instance.Instance, error) {
	if err := registry.Discover(ctx); err != nil {
		return nil, fmt.Errorf("find instances: %w", err)
	}
	if choice == "" {
		choice = os.Getenv(instanceEnv)
	}
	if choice != "" {
		return namedInstance(ctx, registry, choice)
	}
	return onlyHealthyInstance(ctx, registry)
}

// namedInstance returns the instance an ID or a port names, attaching it if
// discovery didn't find it.
func namedInstance(ctx context.Context, registry *instance.Registry, choice string) (instance.Instance, error) {
	id, err := parseInstanceChoice(registry, choice)
	if err != nil {
		return nil, usageError(err)
	}
	if found, err := registry.Get(id); err == nil {
		return found, nil
	}
	return registry.Attach(ctx, id.Product(), instance.Spec{Port: id.Port()})
}

// parseInstanceChoice reads an instance ID, or a port, which names the
// instance of the only product the CLI knows on that port.
func parseInstanceChoice(registry *instance.Registry, choice string) (instance.ID, error) {
	port, err := strconv.Atoi(choice)
	if err != nil {
		return instance.ParseID(choice)
	}
	products := registry.Products()
	if len(products) != 1 {
		return "", fmt.Errorf("instance %q: give an ID such as aws-emulator:%d, since several products are known", choice, port)
	}
	return instance.NewID(products[0].Product, port)
}

// onlyHealthyInstance returns the one instance that answers, or explains why
// it can't choose.
func onlyHealthyInstance(ctx context.Context, registry *instance.Registry) (instance.Instance, error) {
	var healthy []instance.ID
	for _, status := range registry.List(ctx) {
		if status.Healthy {
			healthy = append(healthy, status.ID)
		}
	}

	switch len(healthy) {
	case 0:
		return nil, fmt.Errorf("no running instance found; start one with `slipwork start`, or name one with --instance")
	case 1:
		return registry.Get(healthy[0])
	default:
		names := make([]string, len(healthy))
		for i, id := range healthy {
			names[i] = string(id)
		}
		return nil, usageError(fmt.Errorf("several instances are running (%s); pick one with --instance or %s",
			strings.Join(names, ", "), instanceEnv))
	}
}
