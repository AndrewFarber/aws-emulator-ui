// S3: TanStack Query hooks for its console, and their query keys.

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { RegionParams } from "@/api/types"
import { useChange } from "../queries"
import { type KeyVersion, type ObjectRef, s3, type Tag } from "./client"

/** S3's query keys; everything shown from a bucket's objects sits under its bucket's key. */
export const s3Keys = {
  all: (where: RegionParams) => ["s3", where] as const,
  buckets: (where: RegionParams) => ["s3", where, "buckets"] as const,
  bucket: (where: RegionParams, bucket: string) => ["s3", where, "objects", bucket] as const,
  objects: (where: RegionParams, bucket: string, prefix: string) =>
    ["s3", where, "objects", bucket, prefix] as const,
}

/** One object's queries, under its bucket's key, so a change to the bucket refreshes them. */
function objectKey(where: RegionParams, object: ObjectRef, part: string) {
  return [...s3Keys.bucket(where, object.bucket), part, object.key, object.versionId ?? ""]
}

export function useBuckets(where: RegionParams) {
  return useQuery({
    queryKey: s3Keys.buckets(where),
    queryFn: () => s3.listBuckets(where),
  })
}

export function useObjects(where: RegionParams, bucket: string, prefix: string) {
  return useInfiniteQuery({
    queryKey: s3Keys.objects(where, bucket, prefix),
    queryFn: ({ pageParam }) => s3.listObjects(where, bucket, prefix, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextToken,
  })
}

export function useCreateBucket(where: RegionParams) {
  return useChange((bucket: string) => s3.createBucket(where, bucket), s3Keys.buckets(where))
}

export function useDeleteBucket(where: RegionParams) {
  return useChange((bucket: string) => s3.deleteBucket(where, bucket), s3Keys.buckets(where))
}

export function useUpload(where: RegionParams, bucket: string) {
  return useChange(
    ({ key, file }: { key: string; file: File }) => s3.upload(where, bucket, key, file),
    s3Keys.bucket(where, bucket),
  )
}

export function useDeleteObject(where: RegionParams, bucket: string) {
  return useChange(
    (key: string) => s3.deleteObject(where, bucket, key),
    s3Keys.bucket(where, bucket),
  )
}

export function useObjectDetails(where: RegionParams, object: ObjectRef) {
  return useQuery({
    queryKey: objectKey(where, object, "details"),
    queryFn: () => s3.head(where, object),
  })
}

export function useObjectStart(where: RegionParams, object: ObjectRef) {
  return useQuery({
    queryKey: objectKey(where, object, "start"),
    queryFn: () => s3.read(where, object),
  })
}

export function useObjectTags(where: RegionParams, object: ObjectRef) {
  return useQuery({
    queryKey: objectKey(where, object, "tags"),
    queryFn: () => s3.tags(where, object),
  })
}

/** Versions and delete markers under a prefix, by folder, page by page. */
export function useVersions(where: RegionParams, bucket: string, prefix: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: [...s3Keys.bucket(where, bucket), "versions", prefix],
    queryFn: ({ pageParam }) => s3.versions(where, bucket, prefix, pageParam),
    initialPageParam: undefined as Awaited<ReturnType<typeof s3.versions>>["next"],
    getNextPageParam: (last) => last.next,
    enabled,
  })
}

/** Every change to a bucket's objects refreshes everything listed or shown from it. */
function useBucketChange<T>(
  where: RegionParams,
  bucket: string,
  change: (input: T) => Promise<unknown>,
) {
  return useChange(change, s3Keys.bucket(where, bucket))
}

export function usePutText(where: RegionParams, bucket: string) {
  return useBucketChange(
    where,
    bucket,
    (put: { key: string; text: string; contentType?: string }) =>
      s3.putText(where, bucket, put.key, put.text, put.contentType),
  )
}

export function usePutTags(where: RegionParams, object: ObjectRef) {
  return useBucketChange(where, object.bucket, (tags: Tag[]) => s3.putTags(where, object, tags))
}

export function useDeleteKeys(where: RegionParams, bucket: string) {
  return useBucketChange(where, bucket, (items: KeyVersion[]) =>
    s3.deleteKeys(where, bucket, items),
  )
}

export function useDeleteVersion(where: RegionParams, bucket: string) {
  return useBucketChange(where, bucket, (object: ObjectRef) => s3.deleteVersion(where, object))
}

/** Copies an object; moving (and renaming) also deletes the source. Refreshes both buckets. */
export function useCopyObject(where: RegionParams) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (copy: {
      from: ObjectRef
      to: { bucket: string; key: string }
      move: boolean
      replace?: { contentType?: string; metadata: Record<string, string> }
    }) => {
      await s3.copy(where, copy.from, copy.to, copy.replace)
      if (copy.move) await s3.deleteVersion(where, { ...copy.from, versionId: undefined })
    },
    onSettled: (_data, _error, copy) => {
      qc.invalidateQueries({ queryKey: s3Keys.bucket(where, copy.from.bucket) })
      qc.invalidateQueries({ queryKey: s3Keys.bucket(where, copy.to.bucket) })
    },
  })
}

/** Deletes every version and delete marker in a bucket; returns how many. */
export function useEmptyBucket(where: RegionParams) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (bucket: string) =>
      s3.deleteKeys(where, bucket, await s3.allVersions(where, bucket)),
    onSettled: (_count, _error, bucket) => {
      qc.invalidateQueries({ queryKey: s3Keys.bucket(where, bucket) })
    },
  })
}

/** One key's versions and delete markers, newest first. */
export function useObjectVersions(where: RegionParams, bucket: string, key: string) {
  return useQuery({
    queryKey: [...s3Keys.bucket(where, bucket), "object-versions", key],
    queryFn: async () => {
      const page = await s3.versions(where, bucket, key, undefined, false)
      // The prefix also matches longer keys ("a.json" and "a.json.bak").
      return page.rows.filter((row) => row.key === key)
    },
  })
}
