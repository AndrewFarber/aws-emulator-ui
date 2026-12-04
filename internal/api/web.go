package api

import (
	"bytes"
	"io/fs"
	"net/http"
	"path"
	"strings"
	"time"
)

// indexCSP limits the app page to its own scripts and assets. Styles allow
// inline because components set style attributes and the theme switcher adds a
// <style> element.
const indexCSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
	"img-src 'self' data:; font-src 'self' data:; connect-src 'self'; " +
	"frame-ancestors 'none'; base-uri 'none'; form-action 'self'"

const notBuiltPage = `<!doctype html>
<meta charset="utf-8">
<title>slipwork ui</title>
<p>The frontend isn't built into this slipwork binary.</p>
<p>Run <code>just build-web</code> and restart, or use <code>just dev-web</code> for the Vite dev server.</p>
`

// spa serves the built frontend: real files as they are, and index.html for
// any other path so client-side routes survive a reload.
func spa(web fs.FS) http.Handler {
	files := http.FileServerFS(web)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if name == "" || name == "index.html" {
			serveIndex(w, r, web)
			return
		}
		info, err := fs.Stat(web, name)
		switch {
		case err == nil && !info.IsDir():
			if strings.HasPrefix(name, "assets/") {
				// Vite puts a content hash in every asset's name.
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			}
			w.Header().Set("X-Content-Type-Options", "nosniff")
			files.ServeHTTP(w, r)
		// A missing asset, or a missing top-level file (favicon.svg, say), is a
		// 404. Deeper paths are client routes even with a dot in them: bucket
		// names like /s3/logs.example.com have an "extension".
		case strings.HasPrefix(name, "assets/") || (!strings.Contains(name, "/") && path.Ext(name) != ""):
			http.NotFound(w, r)
		default:
			serveIndex(w, r, web)
		}
	})
}

func serveIndex(w http.ResponseWriter, r *http.Request, web fs.FS) {
	h := w.Header()
	h.Set("Cache-Control", "no-cache")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", indexCSP)
	h.Set("Referrer-Policy", "no-referrer")
	page, err := fs.ReadFile(web, "index.html")
	if err != nil {
		page = []byte(notBuiltPage)
	}
	h.Set("Content-Type", "text/html; charset=utf-8")
	http.ServeContent(w, r, "index.html", time.Time{}, bytes.NewReader(page))
}

// devPage answers non-API paths in --dev mode, where Vite serves the app.
func devPage(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.WriteHeader(http.StatusNotFound)
	_, _ = w.Write([]byte("slipwork ui --dev serves only /api/; open the Vite dev server instead.\n"))
}
