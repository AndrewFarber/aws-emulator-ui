// A request to one REST API method, as the console builds it: the path with
// its parameters filled in, a query string, headers, and the URL and curl
// command for a stage. Plain functions, no React, so `just test-web` tests
// them under plain Node.

/** A path parameter: its name, and whether it's greedy ({proxy+}: slashes allowed). */
export type PathParameter = { name: string; greedy: boolean }

/** The parameters in a resource's path: /items/{id}/{proxy+} has id and proxy. */
export function pathParameters(path: string): PathParameter[] {
  return [...path.matchAll(/\{([^}+]+)(\+?)\}/g)].map((m) => ({ name: m[1], greedy: m[2] === "+" }))
}

/**
 * A resource's path with its parameters filled in: each value URL-encoded,
 * but a greedy one keeps its slashes. Undefined while one is empty.
 */
export function fillPath(path: string, values: Record<string, string>): string | undefined {
  let missing = false
  const filled = path.replace(/\{([^}+]+)(\+?)\}/g, (_, name: string, plus: string) => {
    const value = values[name] ?? ""
    if (value === "") missing = true
    return plus ? value.split("/").map(encodeURIComponent).join("/") : encodeURIComponent(value)
  })
  return missing ? undefined : filled
}

/** A query string as typed (x=1&y=2, with or without ?), without its question mark. */
export function queryString(text: string): string {
  return text.trim().replace(/^\?/, "")
}

/** A path and a query string as one, as TestInvokeMethod takes them. */
export function pathWithQuery(path: string, query: string): string {
  const q = queryString(query)
  return q ? `${path}?${q}` : path
}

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

/** Where an instance serves a REST API's stage: /_aws/execute-api/<id>/<stage>. */
export function stageUrl(endpoint: string, apiId: string, stage: string): string {
  return `${endpoint.replace(/\/$/, "")}/_aws/execute-api/${apiId}/${stage}`
}

/** A shell word, single-quoted. */
function quote(word: string): string {
  return `'${word.replaceAll("'", "'\\''")}'`
}

/** A curl command for a request to a stage; -k, since the instance's certificate is its own. */
export function curlCommand(
  method: string,
  url: string,
  headers: Record<string, string>,
  body: string,
): string {
  const parts = ["curl", "-k"]
  if (method !== "GET") parts.push("-X", method)
  for (const [name, value] of Object.entries(headers)) parts.push("-H", quote(`${name}: ${value}`))
  if (body !== "") parts.push("--data", quote(body))
  parts.push(quote(url))
  return parts.join(" ")
}
