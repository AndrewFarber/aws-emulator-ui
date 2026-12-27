// What saving an item in the editor does, and why it can't. Plain functions,
// no React, so `just test-frontend` tests them under plain Node.

import { type Item, itemKey, keyId } from "../../api/dynamodb/attribute-values.ts"
import { keyNames } from "../../api/dynamodb/map.ts"
import type { KeySchema } from "../../api/dynamodb/search.ts"

/**
 * How a save writes: a new item that mustn't replace one with its key
 * ("create"), the item it was opened from ("replace"), or, when its key was
 * changed, a new item beside the one it was opened from ("copy").
 */
export type SaveKind = "create" | "replace" | "copy"

export function saveKind(item: Item, opened: Item | undefined, keys: KeySchema): SaveKind {
  if (!opened) return "create"
  const names = keyNames(keys)
  return keyId(itemKey(item, names)) === keyId(itemKey(opened, names)) ? "replace" : "copy"
}

/** Why an item can't be written to a table with this key, or undefined when it can. */
export function keyProblem(item: Item, keys: KeySchema): string | undefined {
  const attributes = keys.sort ? [keys.partition, keys.sort] : [keys.partition]
  for (const key of attributes) {
    const value = item[key.name]
    if (!value) return `The item needs its key attribute ${key.name}.`
    if (value[key.type] === undefined) {
      const named = { S: "a string", N: "a number", B: "binary" }[key.type]
      return `${key.name} is ${named} in this table's key.`
    }
    if (key.type !== "N" && value[key.type] === "") return `${key.name} can't be empty.`
  }
  return undefined
}

/** A new item's starting point: its key attributes, empty, typed as the table's key. */
export function newItem(keys: KeySchema): Item {
  const attributes = keys.sort ? [keys.partition, keys.sort] : [keys.partition]
  return Object.fromEntries(
    attributes.map((key) => [key.name, key.type === "N" ? { N: "0" } : { [key.type]: "" }]),
  ) as Item
}
