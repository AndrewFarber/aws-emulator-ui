// S3: TanStack Query hooks for its console, and their query keys.

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type KeyVersion, type ObjectRef, s3, type Tag } from "./client"

/** S3's query keys; everything shown from a bucket's objects sits under its bucket's key. */
export const s3Keys = {
  buckets: (instance: string) => ["s3", instance, "buckets"] as const,
  bucket: (instance: string, bucket: string) => ["s3", instance, "objects", bucket] as const,
  objects: (instance: string, bucket: string, prefix: string) =>
    ["s3", instance, "objects", bucket, prefix] as const,
}

/** One object's queries, under its bucket's key, so a change to the bucket refreshes them. */
function objectKey(instance: string, object: ObjectRef, part: string) {
  return [...s3Keys.bucket(instance, object.bucket), part, object.key, object.versionId ?? ""]
}

export function useBuckets(instance: string) {
  return useQuery({
    queryKey: s3Keys.buckets(instance),
    queryFn: () => s3.listBuckets(instance),
  })
}

export function useObjects(instance: string, bucket: string, prefix: string) {
  return useInfiniteQuery({
    queryKey: s3Keys.objects(instance, bucket, prefix),
    queryFn: ({ pageParam }) => s3.listObjects(instance, bucket, prefix, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextToken,
  })
}

export function useCreateBucket(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (bucket: string) => s3.createBucket(instance, bucket),
    onSettled: () => qc.invalidateQueries({ queryKey: s3Keys.buckets(instance) }),
  })
}

export function useDeleteBucket(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (bucket: string) => s3.deleteBucket(instance, bucket),
    onSettled: () => qc.invalidateQueries({ queryKey: s3Keys.buckets(instance) }),
  })
}

export function useUpload(instance: string, bucket: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ key, file }: { key: string; file: File }) =>
      s3.upload(instance, bucket, key, file),
    onSettled: () => qc.invalidateQueries({ queryKey: s3Keys.bucket(instance, bucket) }),
  })
}

export function useDeleteObject(instance: string, bucket: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (key: string) => s3.deleteObject(instance, bucket, key),
    onSettled: () => qc.invalidateQueries({ queryKey: s3Keys.bucket(instance, bucket) }),
  })
}

export function useObjectDetails(instance: string, object: ObjectRef) {
  return useQuery({
    queryKey: objectKey(instance, object, "details"),
    queryFn: () => s3.head(instance, object),
  })
}

export function useObjectStart(instance: string, object: ObjectRef) {
  return useQuery({
    queryKey: objectKey(instance, object, "start"),
    queryFn: () => s3.read(instance, object),
  })
}

export function useObjectTags(instance: string, object: ObjectRef) {
  return useQuery({
    queryKey: objectKey(instance, object, "tags"),
    queryFn: () => s3.tags(instance, object),
  })
}

/** Versions and delete markers under a prefix, by folder, page by page. */
export function useVersions(instance: string, bucket: string, prefix: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: [...s3Keys.bucket(instance, bucket), "versions", prefix],
    queryFn: ({ pageParam }) => s3.versions(instance, bucket, prefix, pageParam),
    initialPageParam: undefined as Awaited<ReturnType<typeof s3.versions>>["next"],
    getNextPageParam: (last) => last.next,
    enabled,
  })
}

/** Every change to a bucket's objects refreshes everything listed or shown from it. */
function useBucketChange<T>(
  instance: string,
  bucket: string,
  change: (input: T) => Promise<unknown>,
) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: change,
    onSettled: () => qc.invalidateQueries({ queryKey: s3Keys.bucket(instance, bucket) }),
  })
}

export function usePutText(instance: string, bucket: string) {
  return useBucketChange(
    instance,
    bucket,
    (put: { key: string; text: string; contentType?: string }) =>
      s3.putText(instance, bucket, put.key, put.text, put.contentType),
  )
}

export function usePutTags(instance: string, object: ObjectRef) {
  return useBucketChange(instance, object.bucket, (tags: Tag[]) =>
    s3.putTags(instance, object, tags),
  )
}

export function useDeleteKeys(instance: string, bucket: string) {
  return useBucketChange(instance, bucket, (items: KeyVersion[]) =>
    s3.deleteKeys(instance, bucket, items),
  )
}

export function useDeleteVersion(instance: string, bucket: string) {
  return useBucketChange(instance, bucket, (object: ObjectRef) =>
    s3.deleteVersion(instance, object),
  )
}

/** Copies an object; moving (and renaming) also deletes the source. Refreshes both buckets. */
export function useCopyObject(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (copy: {
      from: ObjectRef
      to: { bucket: string; key: string }
      move: boolean
      replace?: { contentType?: string; metadata: Record<string, string> }
    }) => {
      await s3.copy(instance, copy.from, copy.to, copy.replace)
      if (copy.move) await s3.deleteVersion(instance, { ...copy.from, versionId: undefined })
    },
    onSettled: (_data, _error, copy) => {
      qc.invalidateQueries({ queryKey: s3Keys.bucket(instance, copy.from.bucket) })
      qc.invalidateQueries({ queryKey: s3Keys.bucket(instance, copy.to.bucket) })
    },
  })
}

/** Deletes every version and delete marker in a bucket; returns how many. */
export function useEmptyBucket(instance: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (bucket: string) =>
      s3.deleteKeys(instance, bucket, await s3.allVersions(instance, bucket)),
    onSettled: (_count, _error, bucket) => {
      qc.invalidateQueries({ queryKey: s3Keys.bucket(instance, bucket) })
    },
  })
}

/** One key's versions and delete markers, newest first. */
export function useObjectVersions(instance: string, bucket: string, key: string) {
  return useQuery({
    queryKey: [...s3Keys.bucket(instance, bucket), "object-versions", key],
    queryFn: async () => {
      const page = await s3.versions(instance, bucket, key, undefined, false)
      // The prefix also matches longer keys ("a.json" and "a.json.bak").
      return page.rows.filter((row) => row.key === key)
    },
  })
}
