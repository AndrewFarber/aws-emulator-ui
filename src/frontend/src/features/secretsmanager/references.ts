// Ways to point at a secret from elsewhere, for the page's copy buttons: a
// CloudFormation dynamic reference and an AWS CLI command. Plain functions,
// no React, so `just test-web` tests them.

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

/** A word quoted for a POSIX shell, so it reaches the command as typed. */
export function shellQuote(word: string): string {
  return `'${word.replaceAll("'", `'\\''`)}'`
}

/**
 * The AWS CLI command that prints a secret's current value from the instance:
 * the instance's run folder holds its endpoint, CA and keys, as for ECR's push
 * commands.
 */
export function getValueCommand(runDir: string, name: string): string {
  return [
    `AWS_CONFIG_FILE=${shellQuote(`${runDir}/config`)}`,
    `AWS_SHARED_CREDENTIALS_FILE=${shellQuote(`${runDir}/emulator_credentials`)}`,
    `aws secretsmanager get-secret-value --secret-id ${shellQuote(name)}`,
    "--query SecretString --output text",
  ].join(" ")
}
