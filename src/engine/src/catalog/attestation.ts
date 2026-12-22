// Checks a GitHub artifact attestation: a Sigstore bundle holding an in-toto
// statement about an artifact, signed with a certificate GitHub Actions got
// from Sigstore for one workflow run (ontology rule 13).

import { createHash } from "node:crypto"

import { bundleFromJSON } from "@sigstore/bundle"
import type { TrustedRoot } from "@sigstore/protobuf-specs"
import { toSignedEntity, toTrustMaterial, Verifier } from "@sigstore/verify"

import { EngineError } from "../errors.ts"

/** The OIDC issuer of every GitHub Actions certificate. */
const githubActionsIssuer = "https://token.actions.githubusercontent.com"

/** The payload type of a DSSE envelope holding an in-toto statement. */
const inTotoPayloadType = "application/vnd.in-toto+json"

/** The workflow whose runs may sign: its repository, its file and the ref it ran on. */
export interface Workflow {
  /** "AndrewFarber/aws-emulator-ui" */
  repository: string
  /** ".github/workflows/publish-catalog.yml" */
  path: string
  /** "refs/heads/main" */
  ref: string
}

/** The identity GitHub puts in a workflow run's certificate. */
export function workflowIdentity(workflow: Workflow): string {
  return `https://github.com/${workflow.repository}/${workflow.path}@${workflow.ref}`
}

interface Statement {
  _type?: string
  subject?: { name?: string; digest?: Record<string, string> }[]
}

/**
 * Throws unless bundle is a valid attestation of artifact: its signature,
 * certificate and transparency log entry check out against Sigstore's trusted
 * root, its certificate names the workflow exactly, and its statement's
 * subject is the artifact's digest.
 */
export function verifyAttestation(
  bundle: unknown,
  artifact: Buffer,
  workflow: Workflow,
  trustedRoot: TrustedRoot,
): void {
  let statement: Statement
  try {
    const parsed = bundleFromJSON(bundle)
    const verifier = new Verifier(toTrustMaterial(trustedRoot))
    // An exact match: the library tests the identity as a regular expression.
    const identity = new RegExp(`^${escapeRegExp(workflowIdentity(workflow))}$`)
    verifier.verify(toSignedEntity(parsed), {
      subjectAlternativeName: identity,
      extensions: { issuer: githubActionsIssuer },
    })
    if (parsed.content.$case !== "dsseEnvelope") {
      throw new Error("the bundle signs no in-toto statement")
    }
    const envelope = parsed.content.dsseEnvelope
    if (envelope.payloadType !== inTotoPayloadType) {
      throw new Error(`the bundle signs a ${envelope.payloadType}, not an in-toto statement`)
    }
    statement = JSON.parse(envelope.payload.toString("utf8")) as Statement
  } catch (error) {
    throw notVerified(error)
  }
  if (!statement.subject?.some((subject) => digestMatches(subject.digest, artifact))) {
    throw notVerified(new Error("the attestation is about another artifact"))
  }
}

/** Whether a subject's digest, sha256 or sha512, is the artifact's. */
function digestMatches(digest: Record<string, string> | undefined, artifact: Buffer): boolean {
  if (digest === undefined) {
    return false
  }
  for (const algorithm of ["sha256", "sha512"]) {
    const expected = digest[algorithm]
    if (expected !== undefined) {
      const actual = createHash(algorithm).update(artifact).digest("hex")
      if (actual === expected.toLowerCase()) {
        return true
      }
    }
  }
  return false
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")
}

function notVerified(error: unknown): EngineError {
  const reason = error instanceof Error ? error.message : String(error)
  return new EngineError(
    "unavailable",
    `the catalog's attestation doesn't verify: ${reason}`,
    "CatalogNotVerified",
  )
}
