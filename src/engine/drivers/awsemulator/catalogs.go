package awsemulator

import (
	"embed"
	"io/fs"
)

// embedded holds the catalog of the AWS Emulator release slipwork runs,
// written by `just catalog` (drivers/awsemulator/extract).
//
//go:embed catalogs
var embedded embed.FS

// Catalogs returns the product's catalogs, one folder per release, for
// catalog.NewStore.
func Catalogs() fs.FS {
	catalogs, err := fs.Sub(embedded, "catalogs")
	if err != nil {
		panic(err) // the embed pattern above guarantees the folder
	}
	return catalogs
}
