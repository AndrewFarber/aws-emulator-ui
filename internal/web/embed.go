// Package web holds the built frontend (src/frontend), embedded into slipwork.
//
// `just build-web` (and the Nix build) writes Vite's output to dist/. Only
// dist/.gitkeep is committed, so a plain `go build` still works; slipwork then
// serves a page saying the frontend isn't built.
package web

import (
	"embed"
	"io/fs"
)

//go:embed all:dist
var dist embed.FS

// FS returns the built frontend, rooted at index.html.
func FS() fs.FS {
	sub, err := fs.Sub(dist, "dist")
	if err != nil {
		panic(err) // "dist" is a valid constant path; fs.Sub can't fail
	}
	return sub
}
