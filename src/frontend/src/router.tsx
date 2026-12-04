import { createRootRoute, createRoute, createRouter, redirect } from "@tanstack/react-router"

import { App } from "@/App"
import { InstancesPage } from "@/features/instances/instances-page"
import { BucketsPage } from "@/features/s3/buckets-page"
import { ObjectsPage } from "@/features/s3/objects-page"

// Code-based routes: the instances, then one fixed view per service.
// Add services here, under features/, and to the nav in App.tsx.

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

const routeTree = rootRoute.addChildren([indexRoute, instancesRoute, bucketsRoute, objectsRoute])

export const router = createRouter({ routeTree })

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}
