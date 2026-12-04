import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { engine, s3 } from "./client"
import type { InstanceStatus } from "./types"

export const keys = {
  instances: ["instances"] as const,
  hello: ["hello"] as const,
  buckets: (instance: string) => ["s3", instance, "buckets"] as const,
  bucket: (instance: string, bucket: string) => ["s3", instance, "objects", bucket] as const,
  objects: (instance: string, bucket: string, prefix: string) =>
    ["s3", instance, "objects", bucket, prefix] as const,
}

/** Whether an instance's process is changing state, so status should poll fast. */
function changing(instance: InstanceStatus): boolean {
  const state = instance.process?.state
  return state === "starting" || state === "stopping"
}

/** Every instance the engine knows, polled: fast while one is starting or stopping. */
export function useInstances() {
  return useQuery({
    queryKey: keys.instances,
    queryFn: engine.listInstances,
    refetchInterval: (q) => (q.state.data?.some(changing) ? 500 : 5_000),
  })
}

/** What the engine offers: its products, and whether each can be started here. */
export function useHello() {
  return useQuery({
    queryKey: keys.hello,
    queryFn: engine.hello,
    staleTime: Number.POSITIVE_INFINITY,
  })
}

export function useStartInstance() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ product, port }: { product: string; port: number }) =>
      engine.startInstance(product, port),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.instances }),
  })
}

export function useStopInstance() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: engine.stopInstance,
    onSettled: () => qc.invalidateQueries({ queryKey: keys.instances }),
  })
}

export function useForgetInstance() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: engine.forgetInstance,
    onSettled: () => qc.invalidateQueries({ queryKey: keys.instances }),
  })
}

export function useBuckets(instance: string) {
  return useQuery({
    queryKey: keys.buckets(instance),
    queryFn: () => s3.listBuckets(instance),
  })
}

export function useObjects(instance: string, bucket: string, prefix: string) {
  return useInfiniteQuery({
    queryKey: keys.objects(instance, bucket, prefix),
    queryFn: ({ pageParam }) => s3.listObjects(instance, bucket, prefix, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextToken,
  })
}

export function useCreateBucket(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (bucket: string) => s3.createBucket(instance, bucket),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.buckets(instance) }),
  })
}

export function useDeleteBucket(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (bucket: string) => s3.deleteBucket(instance, bucket),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.buckets(instance) }),
  })
}

export function useUpload(instance: string, bucket: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ key, file }: { key: string; file: File }) =>
      s3.upload(instance, bucket, key, file),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.bucket(instance, bucket) }),
  })
}

export function useDeleteObject(instance: string, bucket: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (key: string) => s3.deleteObject(instance, bucket, key),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.bucket(instance, bucket) }),
  })
}
