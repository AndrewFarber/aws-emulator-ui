import { Outlet, useLocation, useNavigate } from "@tanstack/react-router"
import { SquareCheckIcon } from "lucide-react"

import { InstanceMenu } from "@/components/instance-menu"
import { useInstanceChoice } from "@/components/instance-provider"
import { InstanceOfflineAlert } from "@/components/instance-status"
import { SideNav } from "@/components/side-nav"
import { Button } from "@/components/ui/button"
import { Toaster } from "@/components/ui/toast"

/**
 * The layout around every route (the root route's component): the top bar
 * picks the instance and opens Choose services, the left panel picks what to
 * look at in it.
 */
export function App() {
  const pathname = useLocation({ select: (l) => l.pathname })
  const navigate = useNavigate()
  const { current } = useInstanceChoice()
  // Every page works on the current instance, so while none answers the app
  // shows only the top bar and the alert that says how to start one. The
  // Instances page stays reachable, since that is where they are managed.
  const ready = current?.healthy === true
  const onInstances = pathname === "/instances"

  return (
    <div className="flex min-h-svh flex-col">
      <header className="sticky top-0 z-10 flex h-12 items-center gap-4 border-b bg-background px-4">
        <span className="font-heading font-medium">Slipwork</span>
        <InstanceMenu />
        {ready && (
          <Button
            variant="ghost"
            size="sm"
            aria-current={pathname === "/services" ? "page" : undefined}
            onClick={() => navigate({ to: "/services" })}
          >
            <SquareCheckIcon data-icon="inline-start" />
            Choose services
          </Button>
        )}
      </header>
      <div className="flex flex-1">
        {ready && (
          // The border runs the page's full height. The nav stays in view below the header
          // (h-12, 3rem) and scrolls on its own when it's taller than the window.
          <aside className="w-56 shrink-0 border-r">
            <div className="sticky top-12 max-h-[calc(100svh-3rem)] overflow-y-auto">
              <SideNav />
            </div>
          </aside>
        )}
        <main className="flex w-full min-w-0 max-w-6xl flex-1 flex-col gap-4 p-6">
          {!onInstances && <InstanceOfflineAlert />}
          {(ready || onInstances) && <Outlet />}
        </main>
      </div>
      <Toaster />
    </div>
  )
}
