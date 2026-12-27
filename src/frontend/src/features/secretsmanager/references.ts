// Ways to point at a secret from elsewhere, for the page's copy buttons: a
// CloudFormation dynamic reference and an AWS CLI command. Plain functions,
// no React, so `just test-frontend` tests them.

import { runFolderEnv, shellQuote } from "../../lib/shell.ts"

/**
 * A CloudFormation dynamic reference to a secret's value, or to one field of a
 * JSON value ({{resolve:secretsmanager:app/db:SecretString:password}}). The CDK
 * writes the same for SecretValue.secretsManager.
 */
export function resolveReference(name: string, key?: string): string {
  return key === undefined
    ? `{{resolve:secretsmanager:${name}}}`
    : `{{resolve:secretsmanager:${name}:SecretString:${key}}}`
}

/**
 * The AWS CLI command that prints a secret's current value from the instance,
 * in the chosen region: the instance's run folder holds its endpoint, CA and
 * keys, as for ECR's push commands.
 */
export function getValueCommand(runDir: string, region: string, name: string): string {
  return [
    ...runFolderEnv(runDir, region),
    `aws secretsmanager get-secret-value --secret-id ${shellQuote(name)}`,
    "--query SecretString --output text",
  ].join(" ")
}
