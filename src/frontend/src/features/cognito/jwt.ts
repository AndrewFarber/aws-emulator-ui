// Reads a JSON Web Token's header and claims in the browser, without a
// library. It only decodes: nothing here checks the signature.

/** A token's decoded header and claims. */
export type DecodedJwt = {
  header: Record<string, unknown>
  claims: Record<string, unknown>
}

/** The text a base64url string encodes, read as UTF-8. */
function base64UrlToText(part: string): string {
  const base64 = part.replace(/-/g, "+").replace(/_/g, "/")
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=")
  const binary = atob(padded)
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

/** One part of a token as a JSON object. */
function decodePart(part: string): Record<string, unknown> {
  const value: unknown = JSON.parse(base64UrlToText(part))
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("A token part isn't a JSON object.")
  }
  return value as Record<string, unknown>
}

/** A token's header and claims, or undefined when it isn't a signed JWT (three parts). */
export function decodeJwt(token: string): DecodedJwt | undefined {
  const parts = token.split(".")
  if (parts.length !== 3) return undefined
  try {
    return { header: decodePart(parts[0]), claims: decodePart(parts[1]) }
  } catch {
    return undefined
  }
}

/** The claims that hold times, in seconds since 1970. */
export const timeClaims = new Set(["exp", "iat", "auth_time", "nbf"])

const localTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" })

/** A time claim (seconds since 1970) as local time. */
export function formatClaimTime(seconds: number): string {
  return localTime.format(new Date(seconds * 1000))
}

/** A claim's value as text: strings as they are, anything else as JSON. */
export function claimText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value)
}
