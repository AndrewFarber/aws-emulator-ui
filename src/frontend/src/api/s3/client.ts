// S3: its calls through the engine, with the AWS SDK's own types, and
// the shapes its console works with.

import type { DownloadOutcome } from "../bridge"
import { hasCode, invoke, sdkCall, unwrap } from "../client"
import { type PolicyStatement, withStatements } from "../iam/policies"
import type { S3 } from "../sdk"
import type { ObjectStart } from "../types"
import { batches, copySource, type VersionRow, versionRows } from "./objects"

export type Bucket = { name: string; created: string }

export type S3Object = { key: string; size: number; modified: string }

export type ObjectPage = {
  prefixes: string[]
  objects: S3Object[]
  nextToken?: string
}

/** One object's (or version's) details, from HeadObject. */
export type ObjectDetails = {
  size: number
  contentType?: string
  etag?: string
  modified?: string
  versionId?: string
  storageClass?: string
  encryption?: string
  /** User metadata, without the `x-amz-meta-` prefix. */
  metadata: Record<string, string>
}

export type Tag = { key: string; value: string }

/** One object, or one version of it. */
export type ObjectRef = { bucket: string; key: string; versionId?: string }

/** A page of versions and delete markers under a prefix, with its folders. */
export type VersionPage = {
  prefixes: string[]
  rows: VersionRow[]
  next?: { keyMarker?: string; versionIdMarker?: string }
}

/** A key, or one version of it, to delete. */
export type KeyVersion = { key: string; versionId?: string }

export const s3 = {
  /** A bucket's region; a bucket in us-east-1 has no location constraint. */
  bucketRegion: async (instance: string, bucket: string): Promise<string> => {
    const output = await sdkCall<S3.GetBucketLocationRequest, S3.GetBucketLocationOutput>(
      instance,
      "s3",
      "GetBucketLocation",
      { Bucket: bucket },
    )
    return output.LocationConstraint || "us-east-1"
  },

  /**
   * Adds statements to a bucket's policy, each only once; the policy's other
   * statements are kept (see withStatements). A bucket without one gets one.
   */
  addBucketPolicyStatements: async (
    instance: string,
    bucket: string,
    statements: PolicyStatement[],
  ) => {
    let current: string | undefined
    try {
      const output = await sdkCall<S3.GetBucketPolicyRequest, S3.GetBucketPolicyOutput>(
        instance,
        "s3",
        "GetBucketPolicy",
        { Bucket: bucket },
      )
      current = output.Policy
    } catch (err) {
      if (!hasCode(err, "NoSuchBucketPolicy")) throw err
    }
    const policy = withStatements(current, statements)
    if (policy === undefined) return
    await sdkCall<S3.PutBucketPolicyRequest, object>(instance, "s3", "PutBucketPolicy", {
      Bucket: bucket,
      Policy: policy,
    })
  },

  listBuckets: async (instance: string): Promise<Bucket[]> => {
    const output = await sdkCall<S3.ListBucketsRequest, S3.ListBucketsOutput>(
      instance,
      "s3",
      "ListBuckets",
      {},
    )
    return (output.Buckets ?? []).map((b) => ({
      name: b.Name ?? "",
      created: b.CreationDate ?? "",
    }))
  },

  createBucket: (instance: string, bucket: string) =>
    sdkCall<S3.CreateBucketRequest, S3.CreateBucketOutput>(instance, "s3", "CreateBucket", {
      Bucket: bucket,
    }),

  deleteBucket: (instance: string, bucket: string) =>
    sdkCall<S3.DeleteBucketRequest, object>(instance, "s3", "DeleteBucket", { Bucket: bucket }),

  listObjects: async (
    instance: string,
    bucket: string,
    prefix: string,
    token?: string,
  ): Promise<ObjectPage> => {
    const output = await sdkCall<S3.ListObjectsV2Request, S3.ListObjectsV2Output>(
      instance,
      "s3",
      "ListObjectsV2",
      {
        Bucket: bucket,
        Delimiter: "/",
        MaxKeys: 500,
        ...(prefix ? { Prefix: prefix } : {}),
        ...(token ? { ContinuationToken: token } : {}),
      },
    )
    return {
      prefixes: (output.CommonPrefixes ?? []).map((p) => p.Prefix ?? ""),
      objects: (output.Contents ?? []).map((o) => ({
        key: o.Key ?? "",
        size: o.Size ?? 0,
        modified: o.LastModified ?? "",
      })),
      nextToken: output.IsTruncated ? output.NextContinuationToken : undefined,
    }
  },

  deleteObject: (instance: string, bucket: string, key: string) =>
    sdkCall<S3.DeleteObjectRequest, S3.DeleteObjectOutput>(instance, "s3", "DeleteObject", {
      Bucket: bucket,
      Key: key,
    }),

  upload: async (instance: string, bucket: string, key: string, file: File) =>
    unwrap(
      await window.awsEmulatorUi.upload({
        instance,
        bucket,
        key,
        file,
        contentType: file.type || undefined,
      }),
    ),

  download: async (instance: string, bucket: string, key: string): Promise<DownloadOutcome> =>
    unwrap(
      await window.awsEmulatorUi.download({
        instance,
        bucket,
        key,
        suggestedName: key.split("/").pop() || key,
      }),
    ),

  head: async (instance: string, object: ObjectRef): Promise<ObjectDetails> => {
    const output = await sdkCall<S3.HeadObjectRequest, S3.HeadObjectOutput>(
      instance,
      "s3",
      "HeadObject",
      { Bucket: object.bucket, Key: object.key, VersionId: object.versionId },
    )
    return {
      size: output.ContentLength ?? 0,
      contentType: output.ContentType,
      etag: output.ETag,
      modified: output.LastModified,
      versionId: output.VersionId,
      storageClass: output.StorageClass,
      encryption: output.ServerSideEncryption,
      metadata: output.Metadata ?? {},
    }
  },

  /** The object's first bytes, for its preview (the engine reads the body). */
  read: (instance: string, object: ObjectRef): Promise<ObjectStart> =>
    invoke("s3.read", { instance, ...object }),

  putText: (instance: string, bucket: string, key: string, text: string, contentType?: string) =>
    invoke("s3.putText", { instance, bucket, key, text, contentType }),

  presign: async (instance: string, object: ObjectRef, expiresIn: number): Promise<string> =>
    (await invoke("s3.presign", { instance, ...object, expiresIn })).url,

  tags: async (instance: string, object: ObjectRef): Promise<Tag[]> => {
    const output = await sdkCall<S3.GetObjectTaggingRequest, S3.GetObjectTaggingOutput>(
      instance,
      "s3",
      "GetObjectTagging",
      { Bucket: object.bucket, Key: object.key, VersionId: object.versionId },
    )
    return (output.TagSet ?? []).map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" }))
  },

  /** Replaces the object's tags; no tags deletes its tag set. */
  putTags: async (instance: string, object: ObjectRef, tags: Tag[]) => {
    const target = { Bucket: object.bucket, Key: object.key, VersionId: object.versionId }
    if (tags.length === 0) {
      await sdkCall<S3.DeleteObjectTaggingRequest, S3.DeleteObjectTaggingOutput>(
        instance,
        "s3",
        "DeleteObjectTagging",
        target,
      )
      return
    }
    await sdkCall<S3.PutObjectTaggingRequest, S3.PutObjectTaggingOutput>(
      instance,
      "s3",
      "PutObjectTagging",
      { ...target, Tagging: { TagSet: tags.map((t) => ({ Key: t.key, Value: t.value })) } },
    )
  },

  /**
   * Copies an object (or a version) to a key, with its metadata and tags; or,
   * given replace, with that content type and metadata instead.
   */
  copy: (
    instance: string,
    from: ObjectRef,
    to: { bucket: string; key: string },
    replace?: { contentType?: string; metadata: Record<string, string> },
  ) =>
    sdkCall<S3.CopyObjectRequest, S3.CopyObjectOutput>(instance, "s3", "CopyObject", {
      Bucket: to.bucket,
      Key: to.key,
      CopySource: copySource(from.bucket, from.key, from.versionId),
      ...(replace
        ? {
            MetadataDirective: "REPLACE",
            ContentType: replace.contentType,
            Metadata: replace.metadata,
          }
        : {}),
    }),

  deleteVersion: (instance: string, object: ObjectRef) =>
    sdkCall<S3.DeleteObjectRequest, S3.DeleteObjectOutput>(instance, "s3", "DeleteObject", {
      Bucket: object.bucket,
      Key: object.key,
      VersionId: object.versionId,
    }),

  /** Deletes the keys (or versions) in batches of 1000; fails naming the first that failed. */
  deleteKeys: async (instance: string, bucket: string, items: KeyVersion[]): Promise<number> => {
    for (const batch of batches(items)) {
      const output = await sdkCall<S3.DeleteObjectsRequest, S3.DeleteObjectsOutput>(
        instance,
        "s3",
        "DeleteObjects",
        {
          Bucket: bucket,
          Delete: {
            Objects: batch.map((item) => ({ Key: item.key, VersionId: item.versionId })),
            Quiet: true,
          },
        },
      )
      const failed = output.Errors?.[0]
      if (failed) {
        throw new Error(`Couldn't delete ${failed.Key}: ${failed.Message ?? failed.Code}`)
      }
    }
    return items.length
  },

  /** Every key under the prefix, through every page. */
  allKeys: async (instance: string, bucket: string, prefix: string): Promise<KeyVersion[]> => {
    const keys: KeyVersion[] = []
    let token: string | undefined
    do {
      const output = await sdkCall<S3.ListObjectsV2Request, S3.ListObjectsV2Output>(
        instance,
        "s3",
        "ListObjectsV2",
        { Bucket: bucket, Prefix: prefix, ...(token ? { ContinuationToken: token } : {}) },
      )
      keys.push(...(output.Contents ?? []).map((o) => ({ key: o.Key ?? "" })))
      token = output.IsTruncated ? output.NextContinuationToken : undefined
    } while (token)
    return keys
  },

  /** Every version and delete marker under the prefix, through every page. */
  allVersions: async (instance: string, bucket: string, prefix = ""): Promise<KeyVersion[]> => {
    const items: KeyVersion[] = []
    let next: VersionPage["next"]
    do {
      const page = await s3.versions(instance, bucket, prefix, next, false)
      items.push(...page.rows.map((r) => ({ key: r.key, versionId: r.versionId })))
      next = page.next
    } while (next)
    return items
  },

  /** One page of versions and delete markers under the prefix; by folder unless told not to. */
  versions: async (
    instance: string,
    bucket: string,
    prefix: string,
    after?: VersionPage["next"],
    byFolder = true,
  ): Promise<VersionPage> => {
    const output = await sdkCall<S3.ListObjectVersionsRequest, S3.ListObjectVersionsOutput>(
      instance,
      "s3",
      "ListObjectVersions",
      {
        Bucket: bucket,
        MaxKeys: 500,
        ...(prefix ? { Prefix: prefix } : {}),
        ...(byFolder ? { Delimiter: "/" } : {}),
        ...(after?.keyMarker ? { KeyMarker: after.keyMarker } : {}),
        ...(after?.versionIdMarker ? { VersionIdMarker: after.versionIdMarker } : {}),
      },
    )
    return {
      prefixes: (output.CommonPrefixes ?? []).map((p) => p.Prefix ?? ""),
      rows: versionRows(output.Versions ?? [], output.DeleteMarkers ?? []),
      next: output.IsTruncated
        ? { keyMarker: output.NextKeyMarker, versionIdMarker: output.NextVersionIdMarker }
        : undefined,
    }
  },
}
