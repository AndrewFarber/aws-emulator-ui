import type { Level, Release, ReleaseBasis } from "@/api/types"
import { Badge } from "@/components/ui/badge"

/**
 * How the app names each level (docs/ontology.md, under Closed sets). The
 * engine and the CLI keep the level values; only the app's text uses these.
 */
export const levelLabels: Record<Level, string> = {
  verified: "Tested",
  works: "Works",
  partial: "Known issues",
  none: "Not implemented",
  unknown: "No catalog",
}

/** What each level means, for people reading the app. */
export const levelDescriptions: Record<Level, string> = {
  verified: "Fidelity tests pass against this release",
  works: "Implemented, with no known issue open",
  partial: "Implemented, with a known issue open, or an input it refused",
  none: "A stub that answers 501, or not wired at all",
  unknown: "No catalog for this release",
}

const variants: Record<Level, "default" | "secondary" | "outline" | "destructive" | "ghost"> = {
  verified: "default",
  works: "secondary",
  partial: "outline",
  none: "destructive",
  unknown: "ghost",
}

/** An operation's coverage level, as the engine reports it. */
export function LevelBadge({ level }: { level: Level }) {
  return (
    <Badge variant={variants[level]} title={levelDescriptions[level]}>
      {levelLabels[level]}
    </Badge>
  )
}

/** A release, saying when it is assumed rather than read from the instance. */
export function releaseText(release: Release, basis: ReleaseBasis): string {
  if (!release.version) {
    return "an unknown release"
  }
  const name = `${release.product}@${release.version}`
  return basis === "known" ? name : `${name} (${basis})`
}
