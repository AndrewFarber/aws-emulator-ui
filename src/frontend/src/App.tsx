import { Outlet, useLocation, useNavigate } from "@tanstack/react-router"
import { DatabaseIcon, ServerIcon } from "lucide-react"

import { useStatus } from "@/api/queries"
import { EmulatorOfflineAlert, EmulatorStatusBadge } from "@/components/emulator-status"
import { Button } from "@/components/ui/button"
import { Toaster } from "@/components/ui/toast"

// The emulator itself, then one fixed view per service; add services here, in
// router.tsx and under features/.
const sections = [
  { path: "/emulator", label: "Emulator", icon: ServerIcon },
  { path: "/s3", label: "S3", icon: DatabaseIcon },
] as const

/** The layout around every route (the root route's component). */
export function App() {
  const status = useStatus()
  const pathname = useLocation({ select: (l) => l.pathname })
  return (
    <div className="flex min-h-svh flex-col">
      <header className="flex h-12 items-center gap-4 border-b px-4">
        <span className="font-heading font-medium">Slipwork</span>
        <ServiceNav />
        <div className="ml-auto">
          <EmulatorStatusBadge status={status.data} error={status.error} />
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 p-6">
        {pathname !== "/emulator" && <EmulatorOfflineAlert status={status.data} />}
        <Outlet />
      </main>
      <Toaster />
    </div>
  )
}

// Navigation uses Buttons, not links: the agent bridge only sees ui-sdk
// components, so this keeps every route reachable by an agent too.
function ServiceNav() {
  const pathname = useLocation({ select: (l) => l.pathname })
  const navigate = useNavigate()
  return (
    <nav aria-label="Sections" className="flex gap-1">
      {sections.map(({ path, label, icon: Icon }) => {
        const active = pathname === path || pathname.startsWith(`${path}/`)
        return (
          <Button
            key={path}
            variant={active ? "secondary" : "ghost"}
            size="sm"
            aria-current={active ? "page" : undefined}
            onClick={() => navigate({ to: path })}
          >
            <Icon data-icon="inline-start" />
            {label}
          </Button>
        )
      })}
    </nav>
  )
}
