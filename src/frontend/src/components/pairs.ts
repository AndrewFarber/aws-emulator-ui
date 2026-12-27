// Keys and values a person edits: tags, an S3 object's user metadata, a
// sampling rule's attributes. Plain functions, no React, so `just test-frontend`
// tests them under plain Node.

/** A key and its value: one tag, one metadata entry. */
export type Pair = { key: string; value: string }

/** Why pairs can't be saved, or undefined when they can. */
export function pairsProblem(pairs: Pair[]): string | undefined {
  const keys = pairs.map((pair) => pair.key.trim())
  if (keys.some((key) => key === "")) return "Every key needs a name."
  if (new Set(keys).size !== keys.length) return "Keys must differ."
  return undefined
}

/** Pairs as a record, their keys trimmed: how S3 takes user metadata, and most services tags. */
export function pairsRecord(pairs: Pair[]): Record<string, string> {
  return Object.fromEntries(pairs.map((pair) => [pair.key.trim(), pair.value]))
}
