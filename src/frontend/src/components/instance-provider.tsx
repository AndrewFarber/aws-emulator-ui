import { useQueryClient } from "@tanstack/react-query"
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"

import { keys, useInstances } from "@/api/queries"
import type { InstanceStatus, RegionParams } from "@/api/types"
import { parseChosenRegions, regionOf, regionsStorageKey } from "@/lib/region-choice"

/** Where the chosen instance is remembered between runs of the app. */
const storageKey = "aws-emulator-ui.instance"

interface InstanceChoice {
  /** Every instance the engine knows, once loaded. */
  instances: InstanceStatus[] | undefined
  /** The instance the pages work on: the chosen one, else the first healthy one. */
  current: InstanceStatus | undefined
  /** Chooses the instance the pages work on. */
  choose: (id: string) => void
  /** The current instance's region: the one chosen for it, else its run folder's (rule 16). */
  region: string | undefined
  /** Chooses the region the pages call the current instance in, remembered for it. */
  chooseRegion: (region: string) => void
  /** Why the instances couldn't be listed, if they couldn't. */
  error: unknown
}

const InstanceContext = createContext<InstanceChoice | undefined>(undefined)

function remembered(): string | undefined {
  try {
    return localStorage.getItem(storageKey) ?? undefined
  } catch {
    return undefined
  }
}

function remember(id: string): void {
  try {
    localStorage.setItem(storageKey, id)
  } catch {
    // Storage blocked: the choice lasts this session only.
  }
}

function rememberedRegions(): Record<string, string> {
  try {
    return parseChosenRegions(localStorage.getItem(regionsStorageKey))
  } catch {
    return {}
  }
}

function rememberRegions(chosen: Record<string, string>): void {
  try {
    localStorage.setItem(regionsStorageKey, JSON.stringify(chosen))
  } catch {
    // Storage blocked: the choice lasts this session only.
  }
}

/** Provides the instance list, the current instance and its region to every page. */
export function InstanceProvider({ children }: { children: ReactNode }) {
  const instances = useInstances()
  const [chosen, setChosen] = useState(remembered)
  const [chosenRegions, setChosenRegions] = useState(rememberedRegions)
  const qc = useQueryClient()

  const list = instances.data
  const current = list?.find((i) => i.id === chosen) ?? list?.find((i) => i.healthy) ?? list?.[0]
  const region = current ? regionOf(current, chosenRegions) : undefined

  // When the current instance comes back (started, or restarted with new
  // keys), refetch the pages' data so they recover without a reload: every
  // query but the engine's own, so a new service's pages need nothing here.
  const healthy = current?.healthy
  const wasHealthy = useRef(healthy)
  useEffect(() => {
    if (healthy && wasHealthy.current === false) {
      void qc.invalidateQueries({
        predicate: (q) => q.queryKey[0] !== keys.instances[0] && q.queryKey[0] !== keys.hello[0],
      })
    }
    wasHealthy.current = healthy
  }, [healthy, qc])

  const choose = (id: string) => {
    setChosen(id)
    remember(id)
  }

  // Every page's query keys hold the region, so another region's data is
  // never shown: nothing to clear here.
  const chooseRegion = (next: string) => {
    if (!current) return
    const updated = { ...chosenRegions, [current.id]: next }
    setChosenRegions(updated)
    rememberRegions(updated)
  }

  return (
    <InstanceContext.Provider
      value={{ instances: list, current, choose, region, chooseRegion, error: instances.error }}
    >
      {children}
    </InstanceContext.Provider>
  )
}

export function useInstanceChoice(): InstanceChoice {
  const choice = useContext(InstanceContext)
  if (!choice) {
    throw new Error("useInstanceChoice needs an InstanceProvider above it")
  }
  return choice
}

/** The current instance's ID while it answers, else undefined. */
export function useHealthyInstance(): string | undefined {
  const { current } = useInstanceChoice()
  return current?.healthy ? current.id : undefined
}

/**
 * The current instance's ID, on a page. App shows a page only while the
 * current instance answers (the instances page aside, which doesn't call
 * this), so a page always has one; what renders outside the pages (the side
 * panel) uses useHealthyInstance. For what the engine keeps per release
 * (the catalog), not per region.
 */
export function useInstance(): string {
  const instance = useHealthyInstance()
  if (instance === undefined) {
    throw new Error("useInstance is for pages, which App shows only while an instance answers")
  }
  return instance
}

/**
 * The current instance and its region while it answers, else undefined. The
 * same object until either changes, so effects that depend on it run once.
 */
export function useHealthyWhere(): RegionParams | undefined {
  const { current, region } = useInstanceChoice()
  const instance = current?.healthy ? current.id : undefined
  return useMemo(
    () => (instance === undefined || region === undefined ? undefined : { instance, region }),
    [instance, region],
  )
}

/**
 * The current instance and the region its pages call it in (rule 16), on a
 * page: like useInstance, a page always has one. Every call a page makes, and
 * every query key, names both.
 */
export function useWhere(): RegionParams {
  const where = useHealthyWhere()
  if (where === undefined) {
    throw new Error("useWhere is for pages, which App shows only while an instance answers")
  }
  return where
}
