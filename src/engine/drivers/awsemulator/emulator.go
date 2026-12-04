// Package awsemulator connects to a running AWS Emulator through the run folder it
// writes for each port (~/.aws/emulator/<port>): endpoint, region, keys and CA.
package awsemulator

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"sync"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	awshttp "github.com/aws/aws-sdk-go-v2/aws/transport/http"
	"github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/credentials"
)

// ErrNotRunning means the run folder for the port is missing or incomplete:
// no emulator was started on it, or it hasn't finished starting.
var ErrNotRunning = errors.New("emulator not running")

// RunDir is the folder the emulator writes its config, keys and CA to when it
// listens on port.
func RunDir(port int) (string, error) {
	root, err := runRoot()
	if err != nil {
		return "", err
	}
	return filepath.Join(root, strconv.Itoa(port)), nil
}

// runRoot is the folder holding every port's run folder: ~/.aws/emulator.
func runRoot() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("find home folder: %w", err)
	}
	return filepath.Join(home, ".aws", "emulator"), nil
}

// Conn is a connection to one emulator run.
type Conn struct {
	Endpoint string
	Region   string
	// AWS is an SDK config pointed at the emulator, with its keys and CA. It
	// never reads the environment or ~/.aws, so it can't reach real AWS.
	AWS  aws.Config
	http *awshttp.BuildableClient
}

// Healthy checks the emulator's health route.
func (c *Conn) Healthy(ctx context.Context) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.Endpoint+"/__admin/health", http.NoBody)
	if err != nil {
		return fmt.Errorf("build health request: %w", err)
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return fmt.Errorf("reach emulator at %s: %w", c.Endpoint, err)
	}
	defer func() { _ = resp.Body.Close() }() // read-only body; a close error changes nothing
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("emulator health check at %s: %s", c.Endpoint, resp.Status)
	}
	return nil
}

// Source hands out a Conn for a run folder. An emulator restarted on the same
// port writes new keys and a new CA, so Source reloads when those files change.
type Source struct {
	dir  string
	port int

	mu    sync.Mutex
	conn  *Conn
	stamp string
}

// NewSource returns a Source for the run folder dir of the emulator on port
// (see RunDir).
func NewSource(dir string, port int) *Source {
	return &Source{dir: dir, port: port}
}

// Dir is the run folder this Source reads.
func (s *Source) Dir() string { return s.dir }

// Conn returns a connection for the current run, or an error wrapping
// ErrNotRunning when there is none.
func (s *Source) Conn(ctx context.Context) (*Conn, error) {
	stamp, err := s.stampFiles()
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.conn != nil && stamp == s.stamp {
		return s.conn, nil
	}
	conn, err := load(ctx, s.dir, s.port)
	if err != nil {
		return nil, err
	}
	s.conn, s.stamp = conn, stamp
	return conn, nil
}

// stampFiles identifies the current run by its files' sizes and times.
func (s *Source) stampFiles() (string, error) {
	stamp := ""
	for _, name := range []string{"config", "emulator_credentials", "ca.pem"} {
		info, err := os.Stat(filepath.Join(s.dir, name))
		if errors.Is(err, os.ErrNotExist) {
			return "", fmt.Errorf("%w: no %s in %s", ErrNotRunning, name, s.dir)
		}
		if err != nil {
			return "", fmt.Errorf("read emulator run folder: %w", err)
		}
		stamp += fmt.Sprintf("%s:%d:%d;", name, info.Size(), info.ModTime().UnixNano())
	}
	return stamp, nil
}

func load(ctx context.Context, dir string, port int) (*Conn, error) {
	shared, err := config.LoadSharedConfigProfile(ctx, "default", func(o *config.LoadSharedConfigOptions) {
		o.ConfigFiles = []string{filepath.Join(dir, "config")}
		o.CredentialsFiles = []string{filepath.Join(dir, "emulator_credentials")}
	})
	if err != nil {
		return nil, fmt.Errorf("read emulator config in %s: %w", dir, err)
	}
	if shared.BaseEndpoint == "" {
		return nil, fmt.Errorf("%w: no endpoint_url in %s", ErrNotRunning, filepath.Join(dir, "config"))
	}
	if err := checkEndpoint(shared.BaseEndpoint, port); err != nil {
		return nil, fmt.Errorf("endpoint_url in %s: %w", filepath.Join(dir, "config"), err)
	}
	if !shared.Credentials.HasKeys() {
		return nil, fmt.Errorf("%w: no keys in %s", ErrNotRunning, filepath.Join(dir, "emulator_credentials"))
	}

	caFile := shared.CustomCABundle
	if caFile == "" {
		caFile = filepath.Join(dir, "ca.pem")
	}
	pem, err := os.ReadFile(filepath.Clean(caFile))
	if err != nil {
		return nil, fmt.Errorf("read emulator CA: %w", err)
	}
	roots := x509.NewCertPool()
	if !roots.AppendCertsFromPEM(pem) {
		return nil, fmt.Errorf("no certificates in emulator CA %s", caFile)
	}
	// No overall timeout: it would cut off large uploads and downloads. Each
	// request ends with its context (the API request's, or a health check's
	// deadline), and an emulator that stops answering is caught by the
	// response-header timeout.
	client := awshttp.NewBuildableClient().
		WithTimeout(0).
		WithTransportOptions(func(t *http.Transport) {
			t.TLSClientConfig = &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS12}
			t.ResponseHeaderTimeout = time.Minute
		})

	region := shared.Region
	if region == "" {
		region = "us-east-1"
	}
	return &Conn{
		Endpoint: shared.BaseEndpoint,
		Region:   region,
		AWS: aws.Config{
			Region:       region,
			BaseEndpoint: aws.String(shared.BaseEndpoint),
			Credentials:  credentials.StaticCredentialsProvider{Value: shared.Credentials},
			HTTPClient:   client,
		},
		http: client,
	}, nil
}

// checkEndpoint refuses an endpoint that isn't the emulator on this machine,
// on port, over HTTPS. Uploads send the person's files to it, so a run folder
// must not be able to point them anywhere else.
func checkEndpoint(endpoint string, port int) error {
	parsed, err := url.Parse(endpoint)
	if err != nil {
		return fmt.Errorf("%q is not a URL: %w", endpoint, err)
	}
	if parsed.Scheme != "https" {
		return fmt.Errorf("%q is not https", endpoint)
	}
	if parsed.User != nil || (parsed.Path != "" && parsed.Path != "/") || parsed.RawQuery != "" {
		return fmt.Errorf("%q has more than a host and port", endpoint)
	}
	if !isLoopback(parsed.Hostname()) {
		return fmt.Errorf("%q is not on this machine", endpoint)
	}
	if parsed.Port() != strconv.Itoa(port) {
		return fmt.Errorf("%q is not on port %d", endpoint, port)
	}
	return nil
}

// isLoopback reports whether host is localhost or a loopback address.
func isLoopback(host string) bool {
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}
