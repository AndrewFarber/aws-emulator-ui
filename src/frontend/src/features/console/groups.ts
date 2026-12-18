// A generic console's groups: the things a service manages, found in its model
// alone (ontology rule 6). The model's resources come first, with their
// lifecycle operations; the remaining operations are grouped by the noun after
// their verb, as AWS names them: ListBuckets, CreateBucket and DeleteBucket
// make a group "Bucket".

import type { OperationDescription, ServiceDescription } from "@/api/types"

export interface ConsoleGroup {
  name: string
  list?: OperationDescription
  read?: OperationDescription
  create?: OperationDescription
  delete?: OperationDescription
  /** Its other operations, to call from the catalog. */
  others: OperationDescription[]
}

const verbs = /^(List|Describe|Get|Create|Delete|Update|Put)([A-Z][A-Za-z0-9]*)$/

/**
 * A plural noun's singular. The model's own nouns come first, since English
 * alone can't tell "Aliases" (→ "Alias", as in CreateAlias) from "Databases"
 * (→ "Database"). A known noun with "es" or "s" cut off wins over the noun
 * itself, since the model names some plurals too ("Parameters", as in
 * GetParameters, is "Parameter"). Otherwise "Policies" → "Policy",
 * "Addresses" → "Address", "Buckets" → "Bucket".
 */
export function singular(noun: string, known: ReadonlySet<string> = new Set()): string {
  if (noun.endsWith("es") && known.has(noun.slice(0, -2))) return noun.slice(0, -2)
  if (noun.endsWith("s") && known.has(noun.slice(0, -1))) return noun.slice(0, -1)
  if (known.has(noun)) return noun
  if (noun.endsWith("ies")) return `${noun.slice(0, -3)}y`
  if (/(ss|x|ch|sh)es$/.test(noun)) return noun.slice(0, -2)
  if (noun.endsWith("s") && !noun.endsWith("ss")) return noun.slice(0, -1)
  return noun
}

/** The service's groups, those with something to list or create, by name. */
export function consoleGroups(description: ServiceDescription): ConsoleGroup[] {
  const byName = new Map(description.operations.map((operation) => [operation.name, operation]))
  const used = new Set<string>()
  const take = (name: string | undefined) => {
    const operation = name === undefined ? undefined : byName.get(name)
    if (operation) used.add(operation.name)
    return operation
  }

  const groups: ConsoleGroup[] = description.resources.map((resource) => ({
    name: resource.name.replace(/Resource$/, ""),
    list: take(resource.list),
    read: take(resource.read),
    create: take(resource.create ?? resource.put),
    delete: take(resource.delete),
    others: resource.operations.map(take).filter((o) => o !== undefined),
  }))

  // The nouns the model names one of: CreateAlias, DeleteEventBus.
  const singularVerbs = new Set(["Create", "Delete", "Get", "Update", "Put"])
  const known = new Set(
    description.operations.flatMap((operation) => {
      const match = verbs.exec(operation.name)
      return match && singularVerbs.has(match[1]) ? [match[2]] : []
    }),
  )
  // A noun ending in "s" that a list operation takes is a plural, even when a
  // singular verb takes it too (DescribeAlarms and DeleteAlarms), unless the
  // model lists its plural as well (DescribeEventBus, ListEventBuses).
  const listed = new Set(
    description.operations.flatMap((operation) => {
      const match = verbs.exec(operation.name)
      return match && (match[1] === "List" || match[1] === "Describe") ? [match[2]] : []
    }),
  )
  for (const noun of listed) {
    const pluralised = listed.has(`${noun}es`) || listed.has(`${noun}s`)
    if (noun.endsWith("s") && !pluralised) known.delete(noun)
  }

  const byNoun = new Map<string, ConsoleGroup>()
  for (const operation of description.operations) {
    const match = verbs.exec(operation.name)
    if (used.has(operation.name) || !match) continue
    const [, verb, noun] = match
    const name = singular(noun, known)
    const group = byNoun.get(name) ?? { name, others: [] }
    byNoun.set(name, group)
    const plural = noun !== name
    if ((verb === "List" || verb === "Describe") && plural && !group.list) {
      group.list = operation
    } else if ((verb === "Get" || verb === "Describe") && !plural && !group.read) {
      group.read = operation
    } else if (verb === "Create" && !group.create) {
      group.create = operation
    } else if (verb === "Delete" && !group.delete) {
      group.delete = operation
    } else {
      group.others.push(operation)
    }
  }
  return [...groups, ...byNoun.values()]
    .filter((group) => group.list || group.create)
    .sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * What a group's docs come from: the model documents operations, not groups,
 * so its list operation's (what it lists), else its create operation's.
 */
export function groupDocs(group: ConsoleGroup): OperationDescription | undefined {
  return [group.list, group.create].find((operation) => operation?.docs)
}
