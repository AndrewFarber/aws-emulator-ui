// What SSM's calls are split into: names in batches the operations accept,
// and edited tags as the keys to remove and the tags to add. Plain
// functions, no React, so `just test-frontend` tests them under plain Node.

import type { ParameterTag } from "./client.ts"

/** GetParameters and DeleteParameters take at most this many names at once. */
export const nameBatch = 10

/** The items in batches of at most size. */
export function batches<T>(items: T[], size: number = nameBatch): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

/**
 * What saving edited tags calls: the keys to remove (RemoveTagsFromResource),
 * and the tags that are new or changed (AddTagsToResource, which overwrites).
 */
export function tagChanges(
  saved: ParameterTag[],
  edited: ParameterTag[],
): { add: ParameterTag[]; remove: string[] } {
  const before = new Map(saved.map((t) => [t.key, t.value]))
  const after = new Map(edited.map((t) => [t.key.trim(), t.value]))
  const remove = [...before.keys()].filter((key) => !after.has(key))
  const add = [...after.entries()]
    .filter(([key, value]) => before.get(key) !== value)
    .map(([key, value]) => ({ key, value }))
  return { add, remove }
}
