// Where a new bucket lives (ontology rule 16). Plain functions, so they're
// tested without the engine.

import type { Jsonified, S3 } from "../sdk"

/** The region whose buckets have no location constraint: S3's own default. */
const defaultBucketRegion = "us-east-1"

/**
 * CreateBucket's input for a bucket in region. Outside us-east-1 it names the
 * region as its location constraint; without one, S3 (and the emulator)
 * refuses a bucket created through another region's endpoint.
 */
export function createBucketInput(
  bucket: string,
  region: string,
): Jsonified<S3.CreateBucketRequest> {
  if (region === defaultBucketRegion) {
    return { Bucket: bucket }
  }
  const constraint = region as S3.BucketLocationConstraint
  return { Bucket: bucket, CreateBucketConfiguration: { LocationConstraint: constraint } }
}

/** A bucket's region from GetBucketLocation's constraint: none means us-east-1. */
export function regionOfConstraint(constraint: string | undefined | null): string {
  return constraint || defaultBucketRegion
}
