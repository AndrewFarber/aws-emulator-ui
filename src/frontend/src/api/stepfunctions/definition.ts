// A state machine's definition (Amazon States Language) read for the console:
// its states as an outline, and each Task state's resource. Plain functions,
// no React, so `just test-web` tests them under plain Node.

/** One state of a definition, as the outline lists it. */
export type OutlineState = {
  name: string
  /** Task, Pass, Choice, Wait, Parallel, Map, Succeed or Fail. */
  type: string
  /** How deep it sits: 0 at the top, 1 in a Parallel branch or a Map's states, … */
  depth: number
  /** Whether its container starts at it. */
  start: boolean
  /** The states it can go to next: Next, each Choice, Default, each Catch. */
  next: string[]
  /** Whether it ends its container: End, Succeed or Fail. */
  end: boolean
  /** A Task's resource, such as arn:aws:states:::sqs:sendMessage. */
  resource?: string
}

type StateJson = {
  Type?: string
  Next?: string
  End?: boolean
  Default?: string
  Resource?: string
  Choices?: { Next?: string }[]
  Catch?: { Next?: string }[]
  Branches?: StatesJson[]
  ItemProcessor?: StatesJson
  Iterator?: StatesJson
}
type StatesJson = { StartAt?: string; States?: Record<string, StateJson> }

/** A definition's states, outlined in the order it has them, branches under their state. */
export function outline(definition: string): OutlineState[] | undefined {
  let parsed: StatesJson
  try {
    parsed = JSON.parse(definition)
  } catch {
    return undefined
  }
  const states: OutlineState[] = []
  const walk = (container: StatesJson, depth: number) => {
    for (const [name, s] of Object.entries(container.States ?? {})) {
      const next = [
        s.Next,
        ...(s.Choices ?? []).map((c) => c.Next),
        s.Default,
        ...(s.Catch ?? []).map((c) => c.Next),
      ].filter((n): n is string => typeof n === "string")
      states.push({
        name,
        type: s.Type ?? "",
        depth,
        start: container.StartAt === name,
        next: [...new Set(next)],
        end: s.End === true || s.Type === "Succeed" || s.Type === "Fail",
        ...(s.Resource !== undefined && { resource: s.Resource }),
      })
      for (const branch of s.Branches ?? []) walk(branch, depth + 1)
      const items = s.ItemProcessor ?? s.Iterator
      if (items) walk(items, depth + 1)
    }
  }
  walk(parsed, 0)
  return states
}

/** Each Task state's resource, by the state's name, from every level. */
export function taskResources(definition: string): Map<string, string> {
  const resources = new Map<string, string>()
  for (const state of outline(definition) ?? []) {
    if (state.resource !== undefined) resources.set(state.name, state.resource)
  }
  return resources
}

/** A definition indented, for reading; as it came when it isn't JSON. */
export function prettyDefinition(definition: string): string {
  try {
    return JSON.stringify(JSON.parse(definition), null, 2)
  } catch {
    return definition
  }
}
