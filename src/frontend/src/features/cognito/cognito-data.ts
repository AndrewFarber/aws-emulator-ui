// A user pool's users and URLs as the console searches and copies them:
// ListUsers' filter, and the issuer, JWKS and OpenID configuration URLs the
// instance serves (the probe). Plain functions, no React, so `just test-web`
// tests them under plain Node.

/** The attributes ListUsers can filter on, as the search offers them. */
export const userSearchAttributes = [
  { value: "email", label: "Email" },
  { value: "username", label: "Username" },
  { value: "cognito:user_status", label: "Status" },
  { value: "sub", label: "sub" },
] as const

export type UserSearchAttribute = (typeof userSearchAttributes)[number]["value"]

/**
 * ListUsers' Filter for an attribute starting with text (an exact match for
 * status and sub, which ListUsers only compares whole); undefined for no text.
 */
export function userFilter(attribute: UserSearchAttribute, text: string): string | undefined {
  const value = text.trim()
  if (value === "") return undefined
  const quoted = `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
  const exact = attribute === "cognito:user_status" || attribute === "sub"
  return `${attribute} ${exact ? "=" : "^="} ${quoted}`
}

/** Where the instance serves a pool's issuer, its JWKS and its OpenID configuration. */
export function issuerUrls(endpoint: string, pool: string) {
  const issuer = `${endpoint}/${pool}`
  return {
    issuer,
    jwks: `${issuer}/.well-known/jwks.json`,
    openid: `${issuer}/.well-known/openid-configuration`,
  }
}
