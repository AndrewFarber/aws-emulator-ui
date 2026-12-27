// Shell lines a person copies and pastes: words quoted for a POSIX shell, and
// the environment that points the AWS CLI at an instance. Plain functions, no
// React, so `just test-frontend` tests them under plain Node.

/** Characters a shell word can hold without quotes: what Python's shlex.quote leaves alone. */
const plainWord = /^[\w@%+=:,./-]+$/

/**
 * A word quoted for a POSIX shell, so it reaches the command as typed: left
 * as it is when it holds only plain characters, else in single quotes.
 */
export function shellQuote(word: string): string {
  if (plainWord.test(word)) return word
  return `'${word.replaceAll("'", `'\\''`)}'`
}

/** An environment variable's line for a shell: `export NAME=value`, the value quoted. */
export function exportLine(name: string, value: string): string {
  return `export ${name}=${shellQuote(value)}`
}

/**
 * The variables that point the AWS CLI at an instance through its run folder,
 * as NAME=value words: its config names the endpoint, its credentials file
 * holds the instance's own keys, AWS_CA_BUNDLE names the run folder's CA (the
 * CLI prefers it to the config's ca_bundle, which for a container instance is
 * a path inside the container), and AWS_REGION, which the CLI prefers to the
 * config's region (always us-east-1), names the region chosen (rule 16).
 */
export function runFolderEnv(runDir: string, region: string): string[] {
  return [
    `AWS_CONFIG_FILE=${shellQuote(`${runDir}/config`)}`,
    `AWS_SHARED_CREDENTIALS_FILE=${shellQuote(`${runDir}/emulator_credentials`)}`,
    `AWS_CA_BUNDLE=${shellQuote(`${runDir}/ca.pem`)}`,
    `AWS_REGION=${shellQuote(region)}`,
  ]
}
