// An AWS Emulator's run folder: ~/.aws/emulator/<port>, where each emulator
// writes its endpoint, region, keys and CA when it starts, and which it empties
// when it stops. Only the instances code reads it.

import { readFile, stat } from "node:fs/promises"
import { request } from "node:https"
import { homedir } from "node:os"
import { join } from "node:path"

import { EngineError } from "../errors.ts"

/** How to reach one emulator run. */
export interface Connection {
  endpoint: string
  region: string
  accessKeyId: string
  secretAccessKey: string
  sessionToken?: string
  /** The emulator's CA, in PEM: its HTTPS certificate is signed by it. */
  ca: string
}

/** The folder holding every port's run folder: ~/.aws/emulator. */
export function runRoot(home: string = homedir()): string {
  return join(home, ".aws", "emulator")
}

/** The run folder of the emulator on port. */
export function runDir(port: number, home?: string): string {
  return join(runRoot(home), String(port))
}

/** The files a complete run folder has. */
const runFiles = ["config", "emulator_credentials", "ca.pem"]

/**
 * Identifies the current run by its files' sizes and times, so a restarted
 * emulator (new keys, new CA) is noticed. Throws "unavailable" while a file is
 * missing: no emulator on the port, or one still starting.
 */
export async function runStamp(dir: string): Promise<string> {
  let stamp = ""
  for (const name of runFiles) {
    try {
      const info = await stat(join(dir, name))
      stamp += `${name}:${info.size}:${info.mtimeMs};`
    } catch {
      throw new EngineError("unavailable", `emulator not running: no ${name} in ${dir}`)
    }
  }
  return stamp
}

/** Reads the connection of the emulator on port from its run folder. */
export async function readConnection(dir: string, port: number): Promise<Connection> {
  await runStamp(dir)
  const config = parseIni(await readFile(join(dir, "config"), "utf8"))
  const credentials = parseIni(await readFile(join(dir, "emulator_credentials"), "utf8"))
  const profile = config.default ?? config["profile default"] ?? {}
  const keys = credentials.default ?? {}

  const endpoint = profile.endpoint_url
  if (!endpoint) {
    throw new EngineError("unavailable", `emulator not running: no endpoint_url in ${dir}/config`)
  }
  checkEndpoint(endpoint, port)
  if (!keys.aws_access_key_id || !keys.aws_secret_access_key) {
    throw new EngineError("unavailable", `emulator not running: no keys in ${dir}`)
  }
  // The run folder's own copy, never the config's ca_bundle: a container's
  // config names the path inside the container (rule 17).
  const ca = await readFile(join(dir, "ca.pem"), "utf8")
  if (!ca.includes("BEGIN CERTIFICATE")) {
    throw new EngineError("unavailable", `no certificates in the emulator's CA in ${dir}`)
  }
  return {
    endpoint: endpoint.replace(/\/$/, ""),
    region: profile.region || "us-east-1",
    accessKeyId: keys.aws_access_key_id,
    secretAccessKey: keys.aws_secret_access_key,
    sessionToken: keys.aws_session_token,
    ca,
  }
}

/**
 * Refuses an endpoint that isn't an emulator on this machine, on port, over
 * HTTPS. Uploads send the person's files to it, so a run folder must not be
 * able to point them anywhere else.
 */
export function checkEndpoint(endpoint: string, port: number): void {
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    throw new EngineError("invalid", `endpoint_url ${JSON.stringify(endpoint)} is not a URL`)
  }
  const problem = endpointProblem(url, port)
  if (problem) {
    throw new EngineError("invalid", `endpoint_url ${JSON.stringify(endpoint)} ${problem}`)
  }
}

function endpointProblem(url: URL, port: number): string | undefined {
  if (url.protocol !== "https:") {
    return "is not https"
  }
  if (url.username || url.password || (url.pathname !== "" && url.pathname !== "/") || url.search) {
    return "has more than a host and port"
  }
  if (!isLoopback(url.hostname)) {
    return "is not on this machine"
  }
  if (url.port !== String(port)) {
    return `is not on port ${port}`
  }
  return undefined
}

/** Whether host is localhost or a loopback address (127.0.0.0/8 or ::1). */
function isLoopback(host: string): boolean {
  return host === "localhost" || /^127(\.\d{1,3}){3}$/.test(host) || host === "[::1]"
}

/** How long one health check may take. */
const healthTimeoutMs = 2000

/** Resolves when the emulator answers its health route with 200. */
export function checkHealth(connection: Connection): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = request(
      `${connection.endpoint}/__admin/health`,
      { ca: connection.ca, timeout: healthTimeoutMs },
      (res) => {
        res.resume()
        if (res.statusCode === 200) {
          resolve()
        } else {
          reject(new Error(`emulator health check at ${connection.endpoint}: ${res.statusCode}`))
        }
      },
    )
    req.on("timeout", () => req.destroy(new Error("health check timed out")))
    req.on("error", (error) =>
      reject(new Error(`reach emulator at ${connection.endpoint}: ${error.message}`)),
    )
    req.end()
  })
}

/** Section name → key → value, from the emulator's simple INI files. */
type Ini = Record<string, Record<string, string>>

/** Parses `[section]` headers and `key = value` lines; `#` and `;` start comments. */
export function parseIni(text: string): Ini {
  const ini: Ini = {}
  let section: Record<string, string> | undefined
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (line === "" || line.startsWith("#") || line.startsWith(";")) {
      continue
    }
    const header = /^\[(.+)\]$/.exec(line)
    if (header) {
      section = {}
      ini[header[1].trim()] = section
      continue
    }
    const equals = line.indexOf("=")
    if (section && equals > 0) {
      section[line.slice(0, equals).trim()] = line.slice(equals + 1).trim()
    }
  }
  return ini
}
