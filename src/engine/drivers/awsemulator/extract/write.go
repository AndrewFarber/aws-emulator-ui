package extract

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
)

// catalogFile names a release's catalog in its folder; the store reads it.
const catalogFile = "catalog.json"

// Write writes a release's catalog and models to dir/<version>/, replacing
// every other release's folder in dir: only the release slipwork runs is
// embedded. It removes only folders that hold a catalog.json.
func Write(result Result, dir string) error {
	entries, err := os.ReadDir(dir)
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	for _, entry := range entries {
		folder := filepath.Join(dir, entry.Name())
		if _, err := os.Stat(filepath.Join(folder, catalogFile)); err != nil {
			continue
		}
		if err := os.RemoveAll(folder); err != nil {
			return err
		}
	}

	folder := filepath.Join(dir, result.Catalog.Release.Version)
	if err := os.MkdirAll(folder, 0o755); err != nil { //nolint:gosec // a source folder, readable like the rest
		return err
	}
	if err := writeJSON(filepath.Join(folder, catalogFile), result.Catalog); err != nil {
		return err
	}
	for _, service := range result.Models {
		if err := writeJSON(filepath.Join(folder, string(service.ID)+".json"), service); err != nil {
			return err
		}
	}
	return nil
}

// writeJSON writes v indented, so a release bump diffs readably.
func writeJSON(path string, v any) error {
	var buffer bytes.Buffer
	encoder := json.NewEncoder(&buffer)
	encoder.SetEscapeHTML(false)
	encoder.SetIndent("", " ")
	if err := encoder.Encode(v); err != nil {
		return fmt.Errorf("encode %s: %w", path, err)
	}
	return os.WriteFile(path, buffer.Bytes(), 0o644) //nolint:gosec // a source file, readable like the rest
}
