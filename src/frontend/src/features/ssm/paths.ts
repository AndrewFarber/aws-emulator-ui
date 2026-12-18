// Parameter Store's hierarchy in the console: the paths a list of names makes,
// what sits at one level of it, and a search over every name. Plain functions,
// no React, so `just test-web` tests them under plain Node.
//
// A path here always starts and ends with "/": "/" is the root, "/app/dev/" a
// path under it. A name without a leading "/" ("plain-root") and a name with
// one segment ("/plain") both sit at the root, as AWS has it.

/** The root of the hierarchy. */
export const rootPath = "/"

/** A path that holds parameters, with how many it holds at every level below it. */
export type PathCount = { path: string; count: number }

/** What one level shows: the paths under it and the parameters directly in it. */
export type Level = { paths: PathCount[]; names: string[] }

/**
 * A typed path as the console keeps it: "app/dev", "/app/dev" and "/app/dev/"
 * are all "/app/dev/"; "" and "/" are the root.
 */
export function normalizePath(typed: string): string {
  const segments = typed
    .trim()
    .split("/")
    .filter((segment) => segment !== "")
  if (segments.length === 0) return rootPath
  return `/${segments.join("/")}/`
}

/** Whether a name sits at path or anywhere below it. Every name is under the root. */
export function isUnder(name: string, path: string): boolean {
  return path === rootPath || name.startsWith(path)
}

/** The names at path or anywhere below it, in their order. */
export function namesUnder(names: string[], path: string): string[] {
  return names.filter((name) => isUnder(name, path))
}

/** The paths directly under path, with their counts, and the names directly in it. */
export function levelOf(names: string[], path: string): Level {
  const counts = new Map<string, number>()
  const here: string[] = []
  for (const name of namesUnder(names, path)) {
    const child = childPath(name, path)
    if (child === undefined) {
      here.push(name)
    } else {
      counts.set(child, (counts.get(child) ?? 0) + 1)
    }
  }
  const paths = [...counts.entries()]
    .map(([child, count]) => ({ path: child, count }))
    .sort((a, b) => a.path.localeCompare(b.path))
  return { paths, names: here.sort((a, b) => a.localeCompare(b)) }
}

/**
 * The path directly under path that holds name, or undefined when name sits
 * in path itself. Names without a leading "/" sit at the root.
 */
function childPath(name: string, path: string): string | undefined {
  if (!name.startsWith("/")) return undefined
  const rest = name.slice(path.length)
  const slash = rest.indexOf("/")
  if (slash === -1) return undefined
  return `${path}${rest.slice(0, slash)}/`
}

/** A name or path as it shows under its parent path: "/app/dev/db/" under "/app/dev/" is "db/". */
export function baseName(nameOrPath: string, path: string): string {
  if (!nameOrPath.startsWith(path)) return nameOrPath
  return nameOrPath.slice(path.length)
}

/**
 * Breadcrumb steps for a path:
 * "/app/dev/" -> [{ label: "app", path: "/app/" }, { label: "dev", path: "/app/dev/" }].
 */
export function pathSteps(path: string): Array<{ label: string; path: string }> {
  const steps: Array<{ label: string; path: string }> = []
  let acc = rootPath
  for (const segment of path.split("/").filter((s) => s !== "")) {
    acc += `${segment}/`
    steps.push({ label: segment, path: acc })
  }
  return steps
}

/** The names containing query anywhere, ignoring case (AWS's console searches the same way). */
export function searchNames(names: string[], query: string): string[] {
  const needle = query.trim().toLowerCase()
  if (needle === "") return []
  return names.filter((name) => name.toLowerCase().includes(needle))
}

/** A new parameter's name under path: "/app/dev/" and "port" make "/app/dev/port". */
export function nameUnder(path: string, relative: string): string {
  const trimmed = relative.trim().replace(/^\/+/, "")
  return `${path}${trimmed}`
}
