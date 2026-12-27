// Groups and tags: a group's name, its clone's name, and which tags an edit
// sets or removes. Plain functions, no React, so `just test-frontend` tests them
// under plain Node.

import type { Pair } from "../../api/xray/client.ts"

/** The group every trace is in; it has no filter expression and can't be deleted. */
export const defaultGroupName = "Default"

export function isDefaultGroup(group: { name: string }): boolean {
  return group.name === defaultGroupName
}

/** What AWS's console allows in a group's name: letters, digits and dashes, up to 32. */
const groupNamePattern = /^[A-Za-z0-9-]{1,32}$/

/** Why a group's name can't be used, or undefined when it can. */
export function groupNameProblem(name: string): string | undefined {
  const trimmed = name.trim()
  if (trimmed === "") return "A group needs a name."
  if (!groupNamePattern.test(trimmed)) return "Up to 32 letters, digits and dashes."
  if (trimmed === defaultGroupName) return "Default is X-Ray's own group."
  return undefined
}

/** A clone's name, "<name>-clone" as AWS's console names it, cut to fit 32 characters. */
export function cloneName(name: string): string {
  const suffix = "-clone"
  return `${name.slice(0, 32 - suffix.length)}${suffix}`
}

/** Why tags can't be saved, or undefined when they can. */
export function tagsProblem(tags: Pair[]): string | undefined {
  const keys = tags.map((tag) => tag.key.trim())
  if (keys.some((key) => key === "")) return "Every tag needs a key."
  if (keys.some((key) => key.length > 128)) return "A tag's key is at most 128 characters."
  if (tags.some((tag) => tag.value.length > 256)) return "A tag's value is at most 256 characters."
  if (new Set(keys).size !== keys.length) return "Tag keys must differ."
  return undefined
}

/**
 * What an edit of tags changes: the tags to set (new keys, or a new value)
 * and the keys to remove. Keys are trimmed, as they're saved.
 */
export function tagChanges(saved: Pair[], next: Pair[]): { set: Pair[]; remove: string[] } {
  const before = new Map(saved.map((tag) => [tag.key, tag.value]))
  const after = new Map(next.map((tag) => [tag.key.trim(), tag.value]))
  const set: Pair[] = []
  for (const [key, value] of after) {
    if (before.get(key) !== value) set.push({ key, value })
  }
  const remove = [...before.keys()].filter((key) => !after.has(key))
  return { set, remove }
}
