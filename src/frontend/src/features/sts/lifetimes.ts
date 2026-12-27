// How long STS's temporary credentials may last, from IAM's comparison of its
// operations, and the probe on 1.0.1296. Plain functions, no React, so
// `just test-frontend` tests them under plain Node.

/** The shortest session STS allows, in seconds. */
export const shortestSession = 900

/** A role's maximum session when IAM doesn't say: an hour, AWS's default. */
export const defaultRoleMaximum = 3600

/** GetSessionToken's default for an IAM user: 12 hours. */
export const sessionTokenDefault = 43200

/** GetSessionToken's longest: 36 hours. */
export const sessionTokenMaximum = 129600

/** The typed duration as whole seconds, or undefined when it's out of range. */
export function parseDuration(typed: string, min: number, max: number): number | undefined {
  const seconds = Number(typed)
  if (typed.trim() === "" || !Number.isInteger(seconds)) return undefined
  if (seconds < min || seconds > max) return undefined
  return seconds
}

/** A lifetime for people: "1 h", "1 h 30 min", "15 min". */
export function lifetimeLabel(seconds: number): string {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (hours === 0) return `${minutes} min`
  if (minutes === 0) return `${hours} h`
  return `${hours} h ${minutes} min`
}
