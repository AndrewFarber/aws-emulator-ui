// The left panel's routes, and which of its entries is current. Plain
// functions, no React, so `just test-frontend` tests them under plain Node.

/** Whether the route at pathname is path itself or a page under it. */
export function isUnder(pathname: string, path: string): boolean {
  return pathname === path || pathname.startsWith(`${path}/`)
}

/** The route of a service's operations and the call panel, for navigate's `to` (with params). */
export const operationsRoute = "/catalog/$service"

/** The route of a service's generic console, built from its model alone. */
export const consoleRoute = "/catalog/$service/console"

/** The catalog route of one service: its operations and the call panel. */
export function operationsPath(service: string): string {
  return operationsRoute.replace("$service", service)
}

/** The generic console of one service. */
export function consolePath(service: string): string {
  return consoleRoute.replace("$service", service)
}

/**
 * The service whose page is at pathname: a custom console's page (pages maps
 * each page's path to its service), or a catalog page (/catalog/<service>,
 * its generic console and below). Undefined for every other page.
 */
export function serviceAt(
  pathname: string,
  pages: readonly { path: string; service: string }[],
): string | undefined {
  const page = pages.find((p) => isUnder(pathname, p.path))
  if (page) {
    return page.service
  }
  const catalog = /^\/catalog\/([^/]+)/.exec(pathname)
  return catalog ? decodeURIComponent(catalog[1]) : undefined
}

/** Whether pathname is one of a service's catalog pages: its operations or its generic console. */
export function onCatalogPageOf(pathname: string, service: string): boolean {
  return pathname === operationsPath(service) || pathname === consolePath(service)
}

/**
 * The services the left panel lists: the enabled ones the catalog has, or every
 * enabled one while the catalog's services are unknown (loading, failed, or no
 * instance), so an enabled service's pages don't count as Catalog's meanwhile.
 */
export function listedServices(
  enabled: readonly string[],
  catalog: readonly string[] | undefined,
): readonly string[] {
  if (catalog === undefined) return enabled
  return enabled.filter((service) => catalog.includes(service))
}

/**
 * Whether Catalog is the current entry. A service the panel lists gets its
 * operations and generic console under its own entry, so Catalog is current
 * only for the list and every other service, including an enabled one the
 * catalog no longer has (the panel doesn't list it).
 */
export function catalogIsCurrent(pathname: string, listed: readonly string[]): boolean {
  const onListedService = listed.some((service) => onCatalogPageOf(pathname, service))
  return isUnder(pathname, "/catalog") && !onListedService
}

/** One of a service's catalog entries under its name in the left panel. */
export type CatalogEntry = { label: "Console" | "Operations"; path: string; current: boolean }

/**
 * A service's catalog entries in the left panel. A service with a custom
 * console lists only Operations: its generic console stays a click away
 * there (Open the generic console), and Operations is current while it shows.
 * A service without one lists its generic console first.
 */
export function catalogEntries(
  service: string,
  hasCustomPages: boolean,
  pathname: string,
): CatalogEntry[] {
  const operations = operationsPath(service)
  const console = consolePath(service)
  if (hasCustomPages) {
    return [
      {
        label: "Operations",
        path: operations,
        current: pathname === operations || pathname === console,
      },
    ]
  }
  return [
    { label: "Console", path: console, current: pathname === console },
    { label: "Operations", path: operations, current: pathname === operations },
  ]
}
