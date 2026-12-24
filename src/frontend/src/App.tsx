import { Outlet, useLocation } from "@tanstack/react-router"

import headerIcon from "@/assets/header-icon.png"
import headerIconDark from "@/assets/header-icon-dark.png"
import { GlobalServiceNote } from "@/components/global-service-note"
import { InstanceMenu } from "@/components/instance-menu"
import { useInstanceChoice } from "@/components/instance-provider"
import { InstanceOfflineAlert } from "@/components/instance-status"
import { RegionMenu } from "@/components/region-menu"
import { SideNav } from "@/components/side-nav"
import { ThemeToggle } from "@/components/theme-toggle"
import { InboxButton, TopNav } from "@/components/top-nav"
import { Toaster } from "@/components/ui/toast"
import { useEnabledServices } from "@/features/services/enabled-services"

/**
 * The layout around every route (the root route's component): the top bar
 * picks the instance and its region (rule 16) and opens the catalog, Active
 * services or Settings (Choose services), and on its right the inbox; the left
 * panel opens the enabled services' pages.
 */
export function App() {
  const pathname = useLocation({ select: (l) => l.pathname })
  const { current } = useInstanceChoice()
  const enabled = useEnabledServices()
  // Every page works on the current instance, so while none answers the app
  // shows only the top bar and the alert that says how to start one. The
  // Instances page stays reachable, since that is where they are managed.
  const ready = current?.healthy === true
  const onInstances = pathname === "/instances"

  return (
    <div className="flex min-h-svh flex-col">
      <header className="sticky top-0 z-10 flex h-12 items-center gap-4 border-b bg-background px-4">
        <span className="flex items-center gap-2 font-heading font-medium">
          {/* Decorative: the name beside it says what it is. One per theme. */}
          <img src={headerIcon} alt="" className="size-6 rounded dark:hidden" />
          <img src={headerIconDark} alt="" className="hidden size-6 dark:block" />
          AWS Emulator UI
        </span>
        <div className="flex items-center gap-2">
          <InstanceMenu />
          <RegionMenu />
          {ready && <GlobalServiceNote />}
        </div>
        {ready && <TopNav instance={current.id} />}
        <div className="ml-auto flex items-center gap-1">
          {ready && <InboxButton />}
          <ThemeToggle />
        </div>
      </header>
      <div className="flex flex-1">
        {ready && enabled.length > 0 && (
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
