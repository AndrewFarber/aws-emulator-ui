package awsemulator

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// writeRunFiles fills dir with the three files a run folder holds, the config
// naming endpoint. The CA is never read: the endpoint is refused first.
func writeRunFiles(t *testing.T, dir, endpoint string) {
	t.Helper()
	files := map[string]string{
		"config":               "[default]\nregion = us-east-1\nendpoint_url = " + endpoint + "\n",
		"emulator_credentials": "[default]\naws_access_key_id = AKIDEXAMPLE\naws_secret_access_key = secret\n",
		"ca.pem":               "not read\n",
	}
	for name, content := range files {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

// A run folder is only trusted to point at an emulator on this machine, on
// its own port: anything else could send the person's files elsewhere.
func TestConnRefusesAnEndpointOffThisMachine(t *testing.T) {
	dir := t.TempDir()
	writeRunFiles(t, dir, "https://example.com:9297")

	_, err := NewSource(dir, 9297).Conn(context.Background())
	if err == nil || !strings.Contains(err.Error(), "example.com") {
		t.Fatalf("Conn = %v, want an error naming the refused endpoint", err)
	}
}

func TestCheckEndpoint(t *testing.T) {
	tests := []struct {
		endpoint string
		ok       bool
	}{
		{"https://127.0.0.1:9297", true},
		{"https://[::1]:9297", true},
		{"https://localhost:9297", true},
		{"https://127.0.0.1:9297/", true},
		{"http://127.0.0.1:9297", false},
		{"https://127.0.0.1:9298", false},
		{"https://127.0.0.1", false},
		{"https://192.168.1.5:9297", false},
		{"https://example.com:9297", false},
		{"https://user@127.0.0.1:9297", false},
		{"https://127.0.0.1:9297/path", false},
		{"not a url", false},
	}
	for _, test := range tests {
		err := checkEndpoint(test.endpoint, 9297)
		if (err == nil) != test.ok {
			t.Errorf("checkEndpoint(%q) = %v, want ok %t", test.endpoint, err, test.ok)
		}
	}
}
