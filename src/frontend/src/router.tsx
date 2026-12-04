import { createRootRoute, createRoute, createRouter, redirect } from "@tanstack/react-router"

import { App } from "@/App"
import { InstancesPage } from "@/features/instances/instances-page"
import { BucketsPage } from "@/features/s3/buckets-page"
import { ObjectsPage } from "@/features/s3/objects-page"
import { SettingsPage } from "@/features/s3/settings/settings-page"
import { ServicePage } from "@/features/services/service-page"
import { ServicesPage } from "@/features/services/services-page"

// Code-based routes: the instances, what each service covers (with a call to
// any operation), then one fixed view per service. Add services here, under
// features/, and to the nav in App.tsx.

const rootRoute = createRootRoute({
  component: App,
  notFoundComponent: () => <p className="text-muted-foreground">Nothing here.</p>,
})

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/s3", replace: true })
  },
})

const instancesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/instances",
  component: InstancesPage,
})

const bucketsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/s3",
  component: BucketsPage,
})

/** A bucket's objects, optionally under a prefix ("folder"). */
export type ObjectsSearch = { prefix?: string }

const objectsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/s3/$bucket",
  // Anything but a non-empty string means the bucket root.
  validateSearch: (search: Record<string, unknown>): ObjectsSearch =>
    typeof search.prefix === "string" && search.prefix !== "" ? { prefix: search.prefix } : {},
  component: ObjectsPage,
})

/** The setting shown on a bucket's settings page; the first one when unset. */
export type SettingsSearch = { setting?: string }

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/s3/$bucket/settings",
  validateSearch: (search: Record<string, unknown>): SettingsSearch =>
    typeof search.setting === "string" && search.setting !== "" ? { setting: search.setting } : {},
  component: SettingsPage,
})

const servicesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/services",
  component: ServicesPage,
})

/** The operation shown on a service's page, if one is chosen. */
export type ServiceSearch = { operation?: string }

const serviceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/services/$service",
  validateSearch: (search: Record<string, unknown>): ServiceSearch =>
    typeof search.operation === "string" && search.operation !== ""
      ? { operation: search.operation }
      : {},
  component: ServicePage,
})

const routeTree = rootRoute.addChildren([
  indexRoute,
  instancesRoute,
  servicesRoute,
  serviceRoute,
  bucketsRoute,
  objectsRoute,
  settingsRoute,
])

export const router = createRouter({ routeTree })

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}
