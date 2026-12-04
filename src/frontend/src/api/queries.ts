import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { engine, s3, services, sqs } from "./client"
import type { InstanceStatus } from "./types"

export const keys = {
  instances: ["instances"] as const,
  hello: ["hello"] as const,
  services: (instance: string) => ["services", instance] as const,
  serviceList: (instance: string) => ["services", instance, "list"] as const,
  service: (instance: string, service: string) => ["services", instance, service] as const,
  schemas: (instance: string, service: string, ids: string[]) =>
    ["services", instance, service, "schemas", ...ids] as const,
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

/** Each service's coverage counts, for the instance's release. */
export function useServices(instance: string) {
  return useQuery({
    queryKey: keys.serviceList(instance),
    queryFn: () => services.list(instance),
  })
}

/** Every operation of a service, with its coverage and docs. */
export function useServiceDescription(instance: string, service: string) {
  return useQuery({
    queryKey: keys.service(instance, service),
    queryFn: () => services.describe(instance, service),
  })
}

/** Schemas from the instance's release, with every schema they reach. */
export function useSchemas(instance: string, service: string, ids: string[]) {
  return useQuery({
    queryKey: keys.schemas(instance, service, ids),
    queryFn: () => services.schemas(instance, service, ids),
    enabled: ids.length > 0,
    staleTime: Number.POSITIVE_INFINITY,
  })
}

/**
 * Calls an operation. A 501 lowers the operation's level, so coverage is
 * refetched after every call.
 */
export function useCallOperation(instance: string, service: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ operation, input }: { operation: string; input: unknown }) =>
      services.call(instance, service, operation, input),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: keys.serviceList(instance) })
      void qc.invalidateQueries({ queryKey: keys.service(instance, service), exact: true })
    },
  })
}

// --- SQS ------------------------------------------------------------------

const sqsKeys = {
  all: (instance: string) => ["sqs", instance] as const,
  queues: (instance: string) => ["sqs", instance, "queues"] as const,
  queue: (instance: string, name: string) => ["sqs", instance, "queue", name] as const,
}

export function useQueues(instance: string) {
  return useQuery({ queryKey: sqsKeys.queues(instance), queryFn: () => sqs.listQueues(instance) })
}

/** A queue's URL and details, by name; polled, since messages come and go. */
export function useQueue(instance: string, name: string) {
  return useQuery({
    queryKey: sqsKeys.queue(instance, name),
    queryFn: async () => {
      const url = await sqs.queueUrl(instance, name)
      return { url, ...(await sqs.details(instance, url)) }
    },
    refetchInterval: 5_000,
  })
}

/** Any change to a queue refreshes every queue view of the instance. */
function useSqsMutation<T, R>(instance: string, mutationFn: (variables: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => qc.invalidateQueries({ queryKey: sqsKeys.all(instance) }),
  })
}

export function useCreateQueue(instance: string) {
  return useSqsMutation(instance, ({ name, fifo }: { name: string; fifo: boolean }) =>
    sqs.createQueue(instance, name, fifo),
  )
}

export function useDeleteQueue(instance: string) {
  return useSqsMutation(instance, (url: string) => sqs.deleteQueue(instance, url))
}

export function usePurgeQueue(instance: string) {
  return useSqsMutation(instance, (url: string) => sqs.purgeQueue(instance, url))
}

export function useSendMessage(instance: string, url: string) {
  return useSqsMutation(
    instance,
    (message: { body: string; delaySeconds?: number; groupId?: string }) =>
      sqs.sendMessage(instance, url, message),
  )
}

export function useReceiveMessages(instance: string, url: string) {
  return useSqsMutation(instance, (visibilitySeconds: number) =>
    sqs.receiveMessages(instance, url, visibilitySeconds),
  )
}

export function useDeleteMessage(instance: string, url: string) {
  return useSqsMutation(instance, (receiptHandle: string) =>
    sqs.deleteMessage(instance, url, receiptHandle),
  )
}
