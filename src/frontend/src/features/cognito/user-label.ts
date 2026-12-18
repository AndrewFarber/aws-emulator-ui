import type { PoolUser } from "@/api/cognito/client"

/**
 * How the UI names a user: their email when they have one, since a pool that
 * signs in with email gives each user a UUID as username.
 */
export function userLabel(user: PoolUser): string {
  return user.email ?? user.username
}
