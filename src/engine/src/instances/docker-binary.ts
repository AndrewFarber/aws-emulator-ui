// The docker CLI: where it is, and the environment to run it in.
//
// An app opened from the macOS Finder or Dock, a Windows Start menu entry or a
// Linux desktop entry doesn't get the person's shell PATH (macOS gives only
// /usr/bin:/bin:/usr/sbin:/sbin), so docker is looked for on PATH first, then
// where each platform's Docker installs put it.

import { accessSync, constants } from "node:fs"
import { homedir } from "node:os"
import { posix, win32 } from "node:path"

/** What finding docker depends on, given in tests; this machine's by default. */
export interface DockerSearch {
  platform: NodeJS.Platform
  env: NodeJS.ProcessEnv
  home: string
  /** Whether a file is there and may be run. */
  isExecutable: (path: string) => boolean
}

/** This machine's platform, environment and home folder. */
function thisMachine(): DockerSearch {
  return { platform: process.platform, env: process.env, home: homedir(), isExecutable }
}

/** Whether a file is there and may be run (on Windows: is there). */
function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** The environment variable holding PATH: "Path" on Windows, often. */
function pathKey(env: NodeJS.ProcessEnv): string {
  return Object.keys(env).find((key) => key.toUpperCase() === "PATH") ?? "PATH"
}

/**
 * Where a platform's Docker installs put the docker CLI, most common first.
 * Docker Desktop, Homebrew, OrbStack and Rancher Desktop on macOS; distribution
 * packages, the snap, the rootless install script, Rancher Desktop and Nix on
 * Linux; Docker Desktop and Rancher Desktop on Windows.
 */
export function knownDockerPaths(
  search: Pick<DockerSearch, "platform" | "env" | "home">,
): string[] {
  const { platform, env, home } = search
  if (platform === "win32") {
    const programFiles = [env.ProgramFiles, env.ProgramW6432].filter(
      (dir): dir is string => dir !== undefined,
    )
    const paths = programFiles.map((dir) =>
      win32.join(dir, "Docker", "Docker", "resources", "bin", "docker.exe"),
    )
    if (env.ProgramData) {
      paths.push(win32.join(env.ProgramData, "DockerDesktop", "version-bin", "docker.exe"))
    }
    const rancher = ["resources", "resources", "win32", "bin", "docker.exe"]
    if (env.LOCALAPPDATA) {
      paths.push(win32.join(env.LOCALAPPDATA, "Programs", "Rancher Desktop", ...rancher))
    }
    paths.push(...programFiles.map((dir) => win32.join(dir, "Rancher Desktop", ...rancher)))
    return [...new Set(paths)]
  }
  if (platform === "darwin") {
    return [
      "/usr/local/bin/docker",
      "/opt/homebrew/bin/docker",
      posix.join(home, ".docker", "bin", "docker"),
      "/Applications/Docker.app/Contents/Resources/bin/docker",
      posix.join(home, ".orbstack", "bin", "docker"),
      posix.join(home, ".rd", "bin", "docker"),
    ]
  }
  return [
    "/usr/bin/docker",
    "/usr/local/bin/docker",
    "/snap/bin/docker",
    posix.join(home, "bin", "docker"),
    posix.join(home, ".rd", "bin", "docker"),
    posix.join(home, ".nix-profile", "bin", "docker"),
    "/run/current-system/sw/bin/docker",
    "/nix/var/nix/profiles/default/bin/docker",
  ]
}

/** The docker CLI on PATH, else at a known install path; undefined when there's none. */
export function findDocker(search: DockerSearch = thisMachine()): string | undefined {
  const path = search.platform === "win32" ? win32 : posix
  const name = search.platform === "win32" ? "docker.exe" : "docker"
  const onPath = (search.env[pathKey(search.env)] ?? "")
    .split(path.delimiter)
    .filter((dir) => dir !== "")
    .map((dir) => path.join(dir, name))
  return [...onPath, ...knownDockerPaths(search)].find(search.isExecutable)
}

/**
 * The environment to run the docker CLI in: this one, with the CLI's own
 * folder first on PATH, so the helpers installed beside it (Docker Desktop's
 * docker-credential-desktop, which `docker build` runs to pull its base image)
 * are found even when the app's PATH lacks that folder.
 */
export function dockerEnv(
  bin: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  const path = platform === "win32" ? win32 : posix
  const folder = path.dirname(bin)
  // A bare name ("docker") is looked up on PATH already: never put "." on it.
  if (folder === ".") {
    return env
  }
  const key = pathKey(env)
  const current = env[key]
  const value = current ? `${folder}${path.delimiter}${current}` : folder
  return { ...env, [key]: value }
}
