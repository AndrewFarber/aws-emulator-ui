// Temporary credentials as a person pastes them: shell export lines and a
// credentials-file profile, both pointed at the instance (its endpoint, its
// CA and its region), so the pasted shell calls this instance, not AWS.
// Plain functions, no React, so `just test-frontend` tests them under plain Node.

import { exportLine } from "../../lib/shell.ts"

/** The keys of credentials: temporary ones have a session token, an IAM user's access key none. */
export type CredentialKeys = {
  accessKeyId: string
  secretAccessKey: string
  sessionToken?: string
}

/** Where the credentials are used: the instance's endpoint, its CA file and region. */
export type InstanceEndpoint = {
  endpoint: string
  /** The instance's CA certificate (ca.pem in its run folder), if known. */
  caBundle?: string
  region: string
}

/** The credentials and the instance as shell export lines. */
export function exportLines(keys: CredentialKeys, instance: InstanceEndpoint): string {
  const lines = [
    exportLine("AWS_ACCESS_KEY_ID", keys.accessKeyId),
    exportLine("AWS_SECRET_ACCESS_KEY", keys.secretAccessKey),
    ...(keys.sessionToken ? [exportLine("AWS_SESSION_TOKEN", keys.sessionToken)] : []),
    exportLine("AWS_ENDPOINT_URL", instance.endpoint),
    exportLine("AWS_REGION", instance.region),
  ]
  if (instance.caBundle) lines.push(exportLine("AWS_CA_BUNDLE", instance.caBundle))
  return `${lines.join("\n")}\n`
}

/**
 * The credentials as a profile for ~/.aws/credentials, and the endpoint, region
 * and CA for ~/.aws/config, each under its own header as the AWS CLI reads them.
 */
export function profileBlock(
  keys: CredentialKeys,
  instance: InstanceEndpoint,
  profile: string,
): string {
  const credentials = [
    "# ~/.aws/credentials",
    `[${profile}]`,
    `aws_access_key_id = ${keys.accessKeyId}`,
    `aws_secret_access_key = ${keys.secretAccessKey}`,
    ...(keys.sessionToken ? [`aws_session_token = ${keys.sessionToken}`] : []),
  ]
  const config = [
    "# ~/.aws/config",
    `[profile ${profile}]`,
    `endpoint_url = ${instance.endpoint}`,
    `region = ${instance.region}`,
  ]
  if (instance.caBundle) config.push(`ca_bundle = ${instance.caBundle}`)
  return `${credentials.join("\n")}\n\n${config.join("\n")}\n`
}

/** A profile name from a role session's name: letters, digits, dots, dashes and underscores. */
export function profileName(sessionName: string): string {
  const cleaned = sessionName.replace(/[^\w.-]/g, "-")
  return cleaned === "" ? "emulator-ui" : cleaned
}
