package smithy

import (
	"html"
	"regexp"
	"strings"
)

var (
	// lineBreaks are the tags that end a line of text.
	lineBreaks = regexp.MustCompile(`(?i)</p>|<br\s*/?>|</li>|</ul>|</ol>|</h[1-6]>|</dd>|</dt>`)
	// listItems start a bullet.
	listItems = regexp.MustCompile(`(?i)<li[^>]*>`)
	// tags are every other tag, dropped.
	tags = regexp.MustCompile(`<[^>]*>`)
	// spaces are runs of spaces and tabs.
	spaces = regexp.MustCompile(`[ \t]+`)
	// blankLines are runs of empty lines.
	blankLines = regexp.MustCompile(`\n{3,}`)
)

// plainText turns a documentation trait, which is HTML, into plain text with
// paragraphs and bullets, so the CLI and the app show it without rendering
// HTML.
func plainText(doc string) string {
	if doc == "" {
		return ""
	}
	text := strings.ReplaceAll(doc, "\n", " ")
	text = lineBreaks.ReplaceAllString(text, "\n\n")
	text = listItems.ReplaceAllString(text, "\n- ")
	text = tags.ReplaceAllString(text, "")
	text = html.UnescapeString(text)
	text = spaces.ReplaceAllString(text, " ")

	var lines []string
	for line := range strings.SplitSeq(text, "\n") {
		line = strings.TrimSpace(line)
		// A list nested in a bullet leaves the outer bullet empty.
		if line == "-" {
			continue
		}
		lines = append(lines, line)
	}
	text = strings.Join(lines, "\n")
	text = blankLines.ReplaceAllString(text, "\n\n")
	// A bullet follows the line before it without a blank line between.
	text = strings.ReplaceAll(text, "\n\n- ", "\n- ")
	return strings.TrimSpace(text)
}
