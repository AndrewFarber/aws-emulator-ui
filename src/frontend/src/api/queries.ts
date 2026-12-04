import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef } from "react"

import { ApiError, api } from "./client"

/**
 * True for the API's "no emulator" answer (503). The app shows that once, in
 * the offline banner, so pages can skip their own error for it.
 */
export function isEmulatorOffline(err: unknown): boolean {
  return err instanceof ApiError && err.status === 503
}

export const keys = {
  status: ["status"] as const,
  buckets: ["s3", "buckets"] as const,
  objects: (bucket: string, prefix: string) => ["s3", "objects", bucket, prefix] as const,
  bucket: (bucket: string) => ["s3", "objects", bucket] as const,
}

/**
 * Polls the emulator's health. When it comes back (started, or restarted with
 * new keys), every other query refetches, so pages recover without a reload.
 */
export function useStatus() {
  const qc = useQueryClient()
  const status = useQuery({
    queryKey: keys.status,
    queryFn: api.status,
    // Poll fast while a managed emulator is changing state.
    refetchInterval: (q) => {
      const state = q.state.data?.emulator.managed.state
      return state === "starting" || state === "stopping" ? 500 : 5_000
    },
  })
  const healthy = status.data?.emulator.healthy
  const was = useRef(healthy)
  useEffect(() => {
    if (healthy && was.current === false) {
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== keys.status[0] })
    }
    was.current = healthy
  }, [healthy, qc])
  return status
}

export function useStartEmulator() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: api.emulator.start,
    onSettled: () => qc.invalidateQueries({ queryKey: keys.status }),
  })
}

export function useStopEmulator() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: api.emulator.stop,
    onSettled: () => qc.invalidateQueries({ queryKey: keys.status }),
  })
}

export function useBuckets() {
  return useQuery({ queryKey: keys.buckets, queryFn: api.s3.listBuckets })
}

export function useObjects(bucket: string, prefix: string) {
  return useInfiniteQuery({
    queryKey: keys.objects(bucket, prefix),
    queryFn: ({ pageParam }) => api.s3.listObjects(bucket, prefix, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextToken,
  })
}

export function useCreateBucket() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: api.s3.createBucket,
    onSettled: () => qc.invalidateQueries({ queryKey: keys.buckets }),
  })
}

export function useDeleteBucket() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: api.s3.deleteBucket,
    onSettled: () => qc.invalidateQueries({ queryKey: keys.buckets }),
  })
}

export function usePutObject(bucket: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ key, file }: { key: string; file: File }) => api.s3.putObject(bucket, key, file),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.bucket(bucket) }),
  })
}

export function useDeleteObject(bucket: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (key: string) => api.s3.deleteObject(bucket, key),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.bucket(bucket) }),
  })
}
