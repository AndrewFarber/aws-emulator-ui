// The enabled services (docs/ontology.md): the services the person chose to
// see in the left panel. A per-person preference, kept in the renderer's
// localStorage. Enabling changes only what the person sees, never what the
// engine can call (rule 12). With storage blocked, none is enabled and a
// choice lasts only while the app runs.

import { useSyncExternalStore } from "react"

/** Where the enabled services are remembered: a JSON list of service IDs. */
const storageKey = "aws-emulator-ui.enabledServices"

/** Reads the remembered list; an empty one when there is none or it can't be read. */
function remembered(): readonly string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]")
    if (!Array.isArray(parsed)) {
      return []
    }
    return parsed.filter((id): id is string => typeof id === "string")
  } catch {
    return []
  }
}

function remember(list: readonly string[]): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(list))
  } catch {
    // Storage blocked: the choice lasts this session only.
  }
}

// The current list, read once, then replaced (never changed in place) on each
// change, so useSyncExternalStore sees a new snapshot exactly when it changed.
let enabled: readonly string[] = remembered()
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function snapshot(): readonly string[] {
  return enabled
}

/** The enabled services' IDs, in the order they were enabled. Outside React, for routes. */
export function enabledServices(): readonly string[] {
  return enabled
}

/** Enables or disables one service, and tells every component that shows them. */
export function setServiceEnabled(service: string, on: boolean): void {
  const others = enabled.filter((id) => id !== service)
  enabled = on ? [...others, service] : others
  remember(enabled)
  for (const listener of listeners) {
    listener()
  }
}

/** The enabled services' IDs; the component re-renders when they change. */
export function useEnabledServices(): readonly string[] {
  return useSyncExternalStore(subscribe, snapshot)
}
