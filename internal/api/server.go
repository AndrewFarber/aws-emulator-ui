// Package api is the HTTP server behind `slipwork ui`: a JSON API under /api/ and
// the built frontend everywhere else.
package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"slices"

	"github.com/AndrewFarber/slipwork/src/engine/drivers/awsemulator"
)

// Options configures the server.
type Options struct {
	// Emulator is where the API sends requests.
	Emulator *awsemulator.Source
	// Port is the emulator's port, reported by /api/status.
	Port int
	// Process starts and stops an emulator tied to this server. Nil means the
	// UI can only connect to one started some other way.
	Process *awsemulator.Process
	// S3 serves the /api/s3 routes. Nil means an S3 backed by Emulator.
	S3 S3
	// Web is the built frontend. Nil serves a page pointing at the Vite dev
	// server, for `slipwork ui --dev`.
	Web fs.FS
	// Hosts are the host:port values the server answers to. Requests naming
	// another Host are refused, which stops DNS-rebinding attacks, and state
	// changes from another origin are refused, which stops CSRF.
	Hosts []string
}

// New returns the server's handler.
func New(opts Options) http.Handler {
	s3 := opts.S3
	if s3 == nil {
		s3 = NewEmulatorS3(opts.Emulator)
	}
	apiMux := http.NewServeMux()
	routeEmulator(apiMux, opts.Emulator, opts.Port, opts.Process)
	routeS3(apiMux, s3)
	mux := http.NewServeMux()
	mux.Handle("/api/", jsonFallback(apiMux))
	if opts.Web != nil {
		mux.Handle("/", spa(opts.Web))
	} else {
		mux.HandleFunc("/", devPage)
	}
	return guard(opts.Hosts, mux)
}

// guard refuses requests for other hosts, and state changes from other sites.
func guard(hosts []string, next http.Handler) http.Handler {
	origins := make([]string, 0, len(hosts))
	for _, h := range hosts {
		origins = append(origins, "http://"+h)
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !slices.Contains(hosts, r.Host) {
			writeError(w, http.StatusForbidden, fmt.Sprintf("unexpected Host %q", r.Host))
			return
		}
		switch r.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
		default:
			if o := r.Header.Get("Origin"); o != "" && !slices.Contains(origins, o) {
				writeError(w, http.StatusForbidden, fmt.Sprintf("cross-origin request from %q", o))
				return
			}
			if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" && site != "none" {
				writeError(w, http.StatusForbidden, "cross-site request refused")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

// jsonFallback serves mux, but answers requests matching none of its routes
// with a JSON error instead of the mux's plain-text one: 404 for an unknown
// path, 405 (with Allow) for a known path and the wrong method.
func jsonFallback(mux *http.ServeMux) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h, pattern := mux.Handler(r)
		if pattern != "" {
			mux.ServeHTTP(w, r)
			return
		}
		// Run the mux's own 404/405 handler only to learn its status and
		// Allow header.
		rec := &statusRecorder{header: http.Header{}, code: http.StatusOK}
		h.ServeHTTP(rec, r)
		if rec.code == http.StatusMethodNotAllowed {
			w.Header().Set("Allow", rec.header.Get("Allow"))
			writeError(w, http.StatusMethodNotAllowed, fmt.Sprintf("%s not allowed on %s", r.Method, r.URL.Path))
			return
		}
		writeError(w, http.StatusNotFound, "no such API route")
	})
}

// statusRecorder is a ResponseWriter that keeps the status and headers, and
// discards the body.
type statusRecorder struct {
	header http.Header
	code   int
}

func (s *statusRecorder) Header() http.Header         { return s.header }
func (s *statusRecorder) Write(p []byte) (int, error) { return len(p), nil }
func (s *statusRecorder) WriteHeader(code int)        { s.code = code }

// Error is the body of every API error response.
type Error struct {
	Error string `json:"error"`
	// Code is the AWS error code, when the emulator returned one.
	Code string `json:"code,omitempty"`
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v) // the client went away; nothing to do
}

func writeError(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, Error{Error: msg})
}

// readJSON decodes a small JSON request body into v.
func readJSON(w http.ResponseWriter, r *http.Request, v any) error {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return fmt.Errorf("bad request body: %w", err)
	}
	if dec.More() {
		return errors.New("bad request body: more than one JSON value")
	}
	return nil
}
