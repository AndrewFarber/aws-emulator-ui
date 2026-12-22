// Smithy documentation is HTML. People read it as plain text with paragraphs
// and "- " list items.

const lineBreaks = /<\/p>|<br\s*\/?>|<\/li>|<\/ul>|<\/ol>|<\/h[1-6]>|<\/dd>|<\/dt>/gi
const listItems = /<li[^>]*>/gi
const tags = /<[^>]*>/g
const spaces = /[ \t]+/g
const blankLines = /\n{3,}/g

const entities: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
}

/** Turns Smithy's HTML documentation into plain text. */
export function plainText(doc: string | undefined): string {
  if (!doc) {
    return ""
  }
  let text = doc.replaceAll("\n", " ")
  text = text.replace(lineBreaks, "\n\n")
  text = text.replace(listItems, "\n- ")
  text = text.replace(tags, "")
  text = unescapeHtml(text)
  text = text.replace(spaces, " ")
  text = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "-")
    .join("\n")
  text = text.replace(blankLines, "\n\n")
  text = text.replaceAll("\n\n- ", "\n- ")
  return text.trim()
}

/** Replaces named and numeric HTML entities with their characters. */
function unescapeHtml(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (entity, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      return String.fromCodePoint(Number.parseInt(body.slice(2), 16))
    }
    if (body.startsWith("#")) {
      return String.fromCodePoint(Number.parseInt(body.slice(1), 10))
    }
    return entities[entity.toLowerCase()] ?? entity
  })
}
