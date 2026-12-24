// A presigned URL for one S3 object: a GET signed with SigV4 query parameters,
// for the given region, and the instance's keys, so curl or a browser can fetch the object without
// them until it expires. Signing happens here only; nothing is sent.

import { Sha256 } from "@smithy/core/checksum"
import { SignatureV4 } from "@smithy/signature-v4"

import { EngineError } from "../errors.ts"
import type { Connection } from "../instances/run-folder.ts"
import type { PresignParams, PresignResult } from "../protocol.ts"
import { checkRegion } from "./regions.ts"

/** SigV4's limit for a presigned URL: 7 days, in seconds. */
const maxExpiry = 7 * 24 * 60 * 60

export async function presign(
  connection: Connection,
  params: PresignParams,
): Promise<PresignResult> {
  const region = checkRegion(params.region)
  const { expiresIn } = params
  if (!Number.isInteger(expiresIn) || expiresIn < 1 || expiresIn > maxExpiry) {
    throw new EngineError(
      "invalid",
      `expiresIn must be a whole number of seconds, 1 to ${maxExpiry}`,
    )
  }
  const endpoint = new URL(connection.endpoint)
  // The bucket in the path, as the engine's S3 client addresses it; each key
  // segment encoded once, as S3 signs it (so the signer mustn't encode again).
  const key = params.key.split("/").map(uriEscape).join("/")
  const signer = new SignatureV4({
    service: "s3",
    region,
    credentials: {
      accessKeyId: connection.accessKeyId,
      secretAccessKey: connection.secretAccessKey,
      sessionToken: connection.sessionToken,
    },
    sha256: Sha256,
    uriEscapePath: false,
  })
  const signed = await signer.presign(
    {
      method: "GET",
      protocol: endpoint.protocol,
      hostname: endpoint.hostname,
      port: endpoint.port ? Number(endpoint.port) : undefined,
      path: `/${uriEscape(params.bucket)}/${key}`,
      query: params.versionId ? { versionId: params.versionId } : {},
      // S3 doesn't hash a presigned URL's body; the signer moves this into the query.
      headers: { host: endpoint.host, "x-amz-content-sha256": "UNSIGNED-PAYLOAD" },
    },
    { expiresIn },
  )
  const query = Object.entries(signed.query ?? {})
    .map(([name, value]) => `${uriEscape(name)}=${uriEscape(String(value))}`)
    .join("&")
  return { url: `${endpoint.origin}${signed.path}?${query}` }
}

/**
 * Encodes text as SigV4's canonical request does (RFC 3986): every character
 * but A-Z, a-z, 0-9 and -._~. encodeURIComponent also leaves !'()* alone.
 */
function uriEscape(text: string): string {
  return encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${hex(c)}`)
}

function hex(character: string): string {
  return character.charCodeAt(0).toString(16).toUpperCase()
}
