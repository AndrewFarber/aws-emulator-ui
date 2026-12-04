package smithy

import "testing"

func TestPlainText(t *testing.T) {
	tests := map[string]struct {
		html string
		want string
	}{
		"paragraphs": {
			"<p>One <code>thing</code>.</p><p>Two &amp; three.</p>",
			"One thing.\n\nTwo & three.",
		},
		"a list after a paragraph": {
			"<p>Related:</p><ul><li><p>GetBucketCors</p></li><li>DeleteBucketCors</li></ul>",
			"Related:\n- GetBucketCors\n- DeleteBucketCors",
		},
		"a list in a list": {
			"<p>Errors:</p><ul><li><ul><li>Code: A</li><li>Cause: B</li></ul></li></ul>",
			"Errors:\n- Code: A\n- Cause: B",
		},
		"empty": {"", ""},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			if got := plainText(test.html); got != test.want {
				t.Errorf("plainText = %q, want %q", got, test.want)
			}
		})
	}
}
