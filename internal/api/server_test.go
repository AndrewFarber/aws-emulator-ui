package api

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/aws/smithy-go"

	"github.com/AndrewFarber/slipwork/src/engine/drivers/awsemulator"
)

const host = "127.0.0.1:9296"

// fakeS3 is an in-memory S3: bucket -> key -> content.
type fakeS3 struct {
	buckets map[string]map[string]string
}

func newFakeS3() *fakeS3 { return &fakeS3{buckets: map[string]map[string]string{}} }

func apiErr(code string) error {
	return &smithy.GenericAPIError{Code: code, Message: code + " message"}
}

func (f *fakeS3) ListBuckets(context.Context) ([]Bucket, error) {
	out := []Bucket{}
	for name := range f.buckets {
		out = append(out, Bucket{Name: name})
	}
	return out, nil
}

func (f *fakeS3) CreateBucket(_ context.Context, name string) error {
	if _, ok := f.buckets[name]; ok {
		return apiErr("BucketAlreadyOwnedByYou")
	}
	f.buckets[name] = map[string]string{}
	return nil
}

func (f *fakeS3) DeleteBucket(_ context.Context, name string) error {
	b, ok := f.buckets[name]
	switch {
	case !ok:
		return apiErr("NoSuchBucket")
	case len(b) > 0:
		return apiErr("BucketNotEmpty")
	}
	delete(f.buckets, name)
	return nil
}

func (f *fakeS3) ListObjects(_ context.Context, bucket, prefix, _ string) (ObjectPage, error) {
	b, ok := f.buckets[bucket]
	if !ok {
		return ObjectPage{}, apiErr("NoSuchBucket")
	}
	page := ObjectPage{Prefixes: []string{}, Objects: []Object{}}
	seen := map[string]bool{}
	for key, body := range b {
		rest, ok := strings.CutPrefix(key, prefix)
		if !ok {
			continue
		}
		if dir, _, isDir := strings.Cut(rest, "/"); isDir {
			if p := prefix + dir + "/"; !seen[p] {
				seen[p] = true
				page.Prefixes = append(page.Prefixes, p)
			}
			continue
		}
		page.Objects = append(page.Objects, Object{Key: key, Size: int64(len(body))})
	}
	return page, nil
}

func (f *fakeS3) PutObject(_ context.Context, bucket, key string, body io.Reader, _ int64, _ string) error {
	b, ok := f.buckets[bucket]
	if !ok {
		return apiErr("NoSuchBucket")
	}
	data, err := io.ReadAll(body)
	if err != nil {
		return err
	}
	b[key] = string(data)
	return nil
}

func (f *fakeS3) GetObject(_ context.Context, bucket, key string) (ObjectBody, error) {
	body, ok := f.buckets[bucket][key]
	if !ok {
		return ObjectBody{}, apiErr("NoSuchKey")
	}
	return ObjectBody{Body: io.NopCloser(strings.NewReader(body)), Size: int64(len(body)), ContentType: "text/html"}, nil
}

func (f *fakeS3) DeleteObject(_ context.Context, bucket, key string) error {
	delete(f.buckets[bucket], key)
	return nil
}

func newTestServer(t *testing.T, s3 S3, web *fstest.MapFS) http.Handler {
	t.Helper()
	opts := Options{
		Emulator: awsemulator.NewSource(t.TempDir()),
		Port:     9297,
		S3:       s3,
		Hosts:    []string{host, "localhost:9296"},
	}
	if web != nil {
		opts.Web = web
	}
	return New(opts)
}

func do(t *testing.T, h http.Handler, method, target string, body io.Reader, headers ...string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, "http://"+host+target, body)
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestGuard(t *testing.T) {
	h := newTestServer(t, newFakeS3(), nil)
	tests := []struct {
		name    string
		method  string
		host    string
		headers []string
		want    int
	}{
		{"same-origin read", http.MethodGet, host, nil, http.StatusOK},
		{"localhost alias", http.MethodGet, "localhost:9296", nil, http.StatusOK},
		{"rebound host", http.MethodGet, "evil.example:9296", nil, http.StatusForbidden},
		{"cross-site read is allowed", http.MethodGet, host, []string{"Origin", "http://evil.example"}, http.StatusOK},
		{"same-origin write", http.MethodPost, host, []string{"Origin", "http://" + host}, http.StatusCreated},
		{"write without Origin (curl)", http.MethodPost, host, nil, http.StatusCreated},
		{"cross-origin write", http.MethodPost, host, []string{"Origin", "http://evil.example"}, http.StatusForbidden},
		{"cross-site fetch metadata", http.MethodPost, host, []string{"Sec-Fetch-Site", "cross-site"}, http.StatusForbidden},
	}
	for i, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			target := "/api/s3/buckets"
			var body io.Reader
			if tt.method == http.MethodPost {
				body = strings.NewReader(`{"name":"b` + string(rune('a'+i)) + `"}`)
			}
			req := httptest.NewRequest(tt.method, "http://"+tt.host+target, body)
			for j := 0; j+1 < len(tt.headers); j += 2 {
				req.Header.Set(tt.headers[j], tt.headers[j+1])
			}
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != tt.want {
				t.Fatalf("got %d, want %d: %s", rec.Code, tt.want, rec.Body)
			}
		})
	}
}

func TestS3Routes(t *testing.T) {
	fake := newFakeS3()
	h := newTestServer(t, fake, nil)

	if rec := do(t, h, http.MethodPost, "/api/s3/buckets", strings.NewReader(`{"name":"site"}`)); rec.Code != http.StatusCreated {
		t.Fatalf("create bucket: %d %s", rec.Code, rec.Body)
	}
	rec := do(t, h, http.MethodPost, "/api/s3/buckets", strings.NewReader(`{"name":"site"}`))
	if rec.Code != http.StatusConflict {
		t.Fatalf("create existing bucket: got %d, want 409", rec.Code)
	}
	var e Error
	if err := json.Unmarshal(rec.Body.Bytes(), &e); err != nil || e.Code != "BucketAlreadyOwnedByYou" {
		t.Fatalf("error body: %s (%v)", rec.Body, err)
	}
	if rec := do(t, h, http.MethodPost, "/api/s3/buckets", strings.NewReader(`{"title":"x"}`)); rec.Code != http.StatusBadRequest {
		t.Fatalf("unknown field: got %d, want 400", rec.Code)
	}

	for _, key := range []string{"index.html", "img/logo.png", "img/icons/a.svg"} {
		rec := do(t, h, http.MethodPut, "/api/s3/buckets/site/object?key="+key, strings.NewReader("<b>"+key+"</b>"))
		if rec.Code != http.StatusNoContent {
			t.Fatalf("put %s: %d %s", key, rec.Code, rec.Body)
		}
	}

	var page ObjectPage
	rec = do(t, h, http.MethodGet, "/api/s3/buckets/site/objects?prefix=img/", nil)
	if err := json.Unmarshal(rec.Body.Bytes(), &page); err != nil {
		t.Fatal(err)
	}
	if len(page.Objects) != 1 || page.Objects[0].Key != "img/logo.png" ||
		len(page.Prefixes) != 1 || page.Prefixes[0] != "img/icons/" {
		t.Fatalf("listing under img/: %+v", page)
	}

	rec = do(t, h, http.MethodGet, "/api/s3/buckets/site/object?key=index.html", nil)
	if rec.Code != http.StatusOK || rec.Body.String() != "<b>index.html</b>" {
		t.Fatalf("download: %d %q", rec.Code, rec.Body)
	}
	hdr := rec.Header()
	if got := hdr.Get("Content-Disposition"); got != `attachment; filename=index.html` {
		t.Errorf("Content-Disposition = %q", got)
	}
	if hdr.Get("X-Content-Type-Options") != "nosniff" || hdr.Get("Content-Security-Policy") != "sandbox" {
		t.Errorf("download must not render on this origin: %v", hdr)
	}

	if rec := do(t, h, http.MethodGet, "/api/s3/buckets/site/object?key=missing", nil); rec.Code != http.StatusNotFound {
		t.Fatalf("missing key: got %d, want 404", rec.Code)
	}
	if rec := do(t, h, http.MethodGet, "/api/s3/buckets/site/object", nil); rec.Code != http.StatusBadRequest {
		t.Fatalf("no key: got %d, want 400", rec.Code)
	}
	if rec := do(t, h, http.MethodDelete, "/api/s3/buckets/site", nil); rec.Code != http.StatusConflict {
		t.Fatalf("delete non-empty bucket: got %d, want 409", rec.Code)
	}
	for _, key := range []string{"index.html", "img/logo.png", "img/icons/a.svg"} {
		if rec := do(t, h, http.MethodDelete, "/api/s3/buckets/site/object?key="+key, nil); rec.Code != http.StatusNoContent {
			t.Fatalf("delete %s: %d", key, rec.Code)
		}
	}
	if rec := do(t, h, http.MethodDelete, "/api/s3/buckets/site", nil); rec.Code != http.StatusNoContent {
		t.Fatalf("delete bucket: %d %s", rec.Code, rec.Body)
	}
}

func TestUploadNeedsLength(t *testing.T) {
	h := newTestServer(t, newFakeS3(), nil)
	req := httptest.NewRequest(http.MethodPut, "http://"+host+"/api/s3/buckets/b/object?key=k", io.NopCloser(bytes.NewReader([]byte("x"))))
	req.ContentLength = -1
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusLengthRequired {
		t.Fatalf("got %d, want 411", rec.Code)
	}
}

func TestStatusWithoutEmulator(t *testing.T) {
	h := newTestServer(t, newFakeS3(), nil)
	rec := do(t, h, http.MethodGet, "/api/status", nil)
	var st Status
	if err := json.Unmarshal(rec.Body.Bytes(), &st); err != nil {
		t.Fatal(err)
	}
	if st.Emulator.Healthy || !strings.Contains(st.Emulator.Error, "not running") {
		t.Fatalf("status for an empty run folder: %+v", st.Emulator)
	}
}

func TestEmulatorS3NotRunning(t *testing.T) {
	h := New(Options{Emulator: awsemulator.NewSource(t.TempDir()), Hosts: []string{host}})
	if rec := do(t, h, http.MethodGet, "/api/s3/buckets", nil); rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("got %d, want 503: %s", rec.Code, rec.Body)
	}
}

func TestUnknownAPIRoute(t *testing.T) {
	h := newTestServer(t, newFakeS3(), &fstest.MapFS{"index.html": {Data: []byte("app")}})
	rec := do(t, h, http.MethodGet, "/api/nope", nil)
	if rec.Code != http.StatusNotFound || !strings.Contains(rec.Header().Get("Content-Type"), "json") {
		t.Fatalf("got %d %q, want a JSON 404", rec.Code, rec.Header().Get("Content-Type"))
	}
}

func TestSPA(t *testing.T) {
	web := &fstest.MapFS{
		"index.html":       {Data: []byte("<!doctype html>app"), ModTime: time.Now()},
		"assets/app-1.js":  {Data: []byte("console.log(1)")},
		"favicon.svg":      {Data: []byte("<svg/>")},
		"assets/style.css": {Data: []byte("body{}")},
	}
	h := newTestServer(t, newFakeS3(), web)
	tests := []struct {
		path, want string
		code       int
	}{
		{"/", "<!doctype html>app", http.StatusOK},
		{"/s3/my-bucket", "<!doctype html>app", http.StatusOK},
		{"/s3/logs.example.com", "<!doctype html>app", http.StatusOK},
		{"/s3/site.png?prefix=img/", "<!doctype html>app", http.StatusOK},
		{"/assets/app-1.js", "console.log(1)", http.StatusOK},
		{"/favicon.svg", "<svg/>", http.StatusOK},
		{"/assets/gone-2.js", "", http.StatusNotFound},
		{"/missing.png", "", http.StatusNotFound},
	}
	for _, tt := range tests {
		rec := do(t, h, http.MethodGet, tt.path, nil)
		if rec.Code != tt.code || (tt.want != "" && rec.Body.String() != tt.want) {
			t.Errorf("%s: got %d %q, want %d %q", tt.path, rec.Code, rec.Body, tt.code, tt.want)
		}
	}
	rec := do(t, h, http.MethodGet, "/s3", nil)
	if !strings.Contains(rec.Header().Get("Content-Security-Policy"), "script-src 'self'") {
		t.Errorf("index served without CSP: %v", rec.Header())
	}
	rec = do(t, h, http.MethodGet, "/assets/app-1.js", nil)
	if !strings.Contains(rec.Header().Get("Cache-Control"), "immutable") {
		t.Errorf("hashed asset not cached: %v", rec.Header())
	}
}

func TestSPANotBuilt(t *testing.T) {
	h := newTestServer(t, newFakeS3(), &fstest.MapFS{".gitkeep": {}})
	rec := do(t, h, http.MethodGet, "/", nil)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "just build-web") {
		t.Fatalf("got %d %q", rec.Code, rec.Body)
	}
}

func TestWrongMethodIsJSON405(t *testing.T) {
	h := newTestServer(t, newFakeS3(), nil)
	rec := do(t, h, http.MethodPost, "/api/status", nil)
	if rec.Code != http.StatusMethodNotAllowed || !strings.Contains(rec.Header().Get("Content-Type"), "json") {
		t.Fatalf("got %d %q, want a JSON 405", rec.Code, rec.Header().Get("Content-Type"))
	}
	if allow := rec.Header().Get("Allow"); !strings.Contains(allow, http.MethodGet) {
		t.Errorf("Allow = %q", allow)
	}
}

func TestTooLargeIs413(t *testing.T) {
	for _, code := range []string{"EntityTooLarge", "RequestEntityTooLarge"} {
		rec := httptest.NewRecorder()
		writeAWSError(rec, apiErr(code))
		if rec.Code != http.StatusRequestEntityTooLarge {
			t.Errorf("%s: got %d, want 413", code, rec.Code)
		}
	}
}
