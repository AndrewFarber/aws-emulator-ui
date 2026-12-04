// Command slipwork-catalog extracts AWS Emulator catalogs. `just catalog`
// runs it; see scripts/catalog.sh.
//
//	slipwork-catalog folders
//	    prints the service folders to check out, one per line
//	slipwork-catalog extract -version V -commit C -source DIR [-manifest F -fidelity T] -out DIR
//	    writes the release's catalog to DIR/V/
package main

import (
	"flag"
	"fmt"
	"log"
	"maps"
	"os"
	"slices"

	"github.com/AndrewFarber/slipwork/src/engine/drivers/awsemulator"
	"github.com/AndrewFarber/slipwork/src/engine/drivers/awsemulator/extract"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
)

func main() {
	log.SetFlags(0)
	log.SetPrefix("slipwork-catalog: ")
	if len(os.Args) < 2 {
		log.Fatal("usage: slipwork-catalog folders | extract [flags]")
	}
	switch os.Args[1] {
	case "folders":
		for _, folder := range slices.Sorted(maps.Values(extract.Folders)) {
			fmt.Println(folder)
		}
	case "extract":
		if err := runExtract(os.Args[2:]); err != nil {
			log.Fatal(err)
		}
	default:
		log.Fatalf("unknown command %q", os.Args[1]) //nolint:gosec // quoted with %q, to the developer who typed it
	}
}

func runExtract(args []string) error {
	flags := flag.NewFlagSet("extract", flag.ContinueOnError)
	version := flags.String("version", "", "the release's version, such as 1.0.1046")
	commit := flags.String("commit", "", "the commit the release's tag points at")
	source := flags.String("source", "", "a checkout of the release's tag")
	manifest := flags.String("manifest", "", "the fidelity suite's manifest.jsonl")
	fidelity := flags.String("fidelity", "", "the fidelity suite release the manifest is from")
	out := flags.String("out", "", "the folder of catalogs to write into")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if *version == "" || *commit == "" || *source == "" || *out == "" {
		return fmt.Errorf("extract needs -version, -commit, -source and -out")
	}

	result, err := extract.Extract(extract.Input{
		Release:  instance.Release{Product: awsemulator.Product, Version: *version},
		Source:   *source,
		Commit:   *commit,
		Manifest: *manifest,
		Fidelity: *fidelity,
	})
	if err != nil {
		return err
	}
	if err := extract.Write(result, *out); err != nil {
		return err
	}
	for _, service := range result.Catalog.Services {
		counts := map[string]int{}
		for _, operation := range service.Operations {
			counts[string(operation.Level)]++
		}
		log.Printf("%s %s: %d operations, %v", result.Catalog.Release, service.Service, len(service.Operations), counts)
	}
	return nil
}
