// The inbox: what capture took from an instance (ontology: inbox, capture),
// and switching capture on an external instance. A managed instance's capture
// is always on (rule 15), so only the engine decides it.

import { useQuery } from "@tanstack/react-query"

import { invoke } from "./client"
import { useChange } from "./queries"
import type { CaptureStatus, InboxResult } from "./types"

export const inboxKeys = {
  all: (instance: string) => ["inbox", instance] as const,
}

export const inbox = {
  list: (instance: string): Promise<InboxResult> => invoke("inbox.list", { instance }),
  capture: (instance: string, on: boolean): Promise<CaptureStatus> =>
    invoke("inbox.capture", { instance, on }),
  clear: (instance: string) => invoke("inbox.clear", { instance }),
}

/** The instance's inbox, polled: the engine reads the queue every two seconds. */
export function useInbox(instance: string) {
  return useQuery({
    queryKey: inboxKeys.all(instance),
    queryFn: () => inbox.list(instance),
    refetchInterval: 2_000,
  })
}

export function useSwitchCapture(instance: string) {
  return useChange((on: boolean) => inbox.capture(instance, on), inboxKeys.all(instance))
}

export function useClearInbox(instance: string) {
  return useChange(() => inbox.clear(instance), inboxKeys.all(instance))
}
