// HTTP headers as a person types them in a form. Plain functions, no React, so
// `just test-frontend` tests them under plain Node.

/** Headers typed one a line ("Name: value"), as a record; lines without a colon don't count. */
export function parseHeaders(text: string): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const line of text.split("\n")) {
    const colon = line.indexOf(":")
    if (colon <= 0) continue
    headers[line.slice(0, colon).trim()] = line.slice(colon + 1).trim()
  }
  return headers
}
