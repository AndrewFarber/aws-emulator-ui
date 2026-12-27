// What GetRandomPassword can make. A plain function, no React, so
// `just test-frontend` tests it.

import type { PasswordOptions } from "@/api/secretsmanager/client"

/** Why GetRandomPassword can't make a password with these options, or undefined. */
export function passwordOptionsProblem(options: PasswordOptions): string | undefined {
  const { length } = options
  if (!Number.isInteger(length) || length < 1 || length > 4096) {
    return "The length is 1 to 4,096 characters."
  }
  const kinds = [
    !options.excludeNumbers,
    !options.excludePunctuation,
    !options.excludeUppercase,
    !options.excludeLowercase,
    options.includeSpace,
  ].filter(Boolean).length
  if (kinds === 0) return "Include at least one kind of character."
  if (options.requireEachIncludedType && kinds > length) {
    return `At least one of each kind needs ${kinds} characters or more.`
  }
  return undefined
}
