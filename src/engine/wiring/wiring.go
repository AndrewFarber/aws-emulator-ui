// Package wiring assembles the engine with every driver and invoker slipwork
// ships. The engine binary serves the result; the type generator reads its
// methods. Keeping both on one assembly means the generated TypeScript types
// always match what the engine serves.
package wiring

import (
	"io/fs"

	"github.com/AndrewFarber/slipwork/src/engine"
	"github.com/AndrewFarber/slipwork/src/engine/catalog"
	"github.com/AndrewFarber/slipwork/src/engine/drivers/awsemulator"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/invoke"
	awsinvoke "github.com/AndrewFarber/slipwork/src/engine/invoke/aws"
	"github.com/AndrewFarber/slipwork/src/engine/rpc"
)

// Assembly is the engine with its registry and every method registered.
type Assembly struct {
	Engine   *engine.Engine
	Registry *instance.Registry
	Router   *rpc.Router
}

// New assembles the engine. version is what engine.hello reports;
// emulatorBin is the aws-emulator binary, empty for the one on PATH.
func New(version, emulatorBin string) Assembly {
	registry := instance.NewRegistry(awsemulator.NewDriver(emulatorBin))
	observations := catalog.NewObservations()
	catalogs := catalog.NewStore(map[instance.Product]fs.FS{
		awsemulator.Product: awsemulator.Catalogs(),
	})
	caller := invoke.NewCaller(registry, observations, awsinvoke.NewInvoker())
	eng := engine.New(version, registry, caller, observations, catalogs)

	router := rpc.NewRouter()
	eng.Register(router)
	awsinvoke.RegisterTransfers(router, eng)

	return Assembly{Engine: eng, Registry: registry, Router: router}
}
