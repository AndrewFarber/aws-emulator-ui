import type { Status } from "@/api/client"
import { useStatus } from "@/api/queries"
import {
  emulatorMode,
  RestartEmulatorButton,
  StartEmulatorButton,
  StopEmulatorButton,
} from "@/components/emulator-controls"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { formatDate } from "@/lib/format"
import { LogView } from "./log-view"

const modeLabel = {
  running: "Running (started by slipwork ui)",
  starting: "Starting…",
  stopping: "Stopping…",
  external: "Running (started outside slipwork ui)",
  startable: "Not running",
  unavailable: "Not running",
} as const

export function EmulatorPage() {
  const status = useStatus()
  return (
    <section className="flex flex-col gap-6" aria-labelledby="emulator-title">
      <div className="flex items-center justify-between gap-4">
        <h1 id="emulator-title" className="font-heading font-medium text-lg">
          AWS Emulator
        </h1>
        {status.data && <Controls emu={status.data.emulator} />}
      </div>
      {status.data ? <Details emu={status.data.emulator} /> : <Skeleton className="h-24" />}
      <div className="flex flex-col gap-2">
        <h2 className="font-heading font-medium">Output</h2>
        <LogView />
      </div>
    </section>
  )
}

function Controls({ emu }: { emu: Status["emulator"] }) {
  switch (emulatorMode(emu)) {
    case "running":
      return (
        <div className="flex gap-2">
          <RestartEmulatorButton port={emu.port} />
          <StopEmulatorButton port={emu.port} />
        </div>
      )
    case "startable":
      return <StartEmulatorButton />
    default:
      return null
  }
}

function Details({ emu }: { emu: Status["emulator"] }) {
  const mode = emulatorMode(emu)
  const rows: Array<[string, React.ReactNode]> = [
    [
      "State",
      <Badge key="s" variant={emu.healthy ? "outline" : "secondary"}>
        {modeLabel[mode]}
      </Badge>,
    ],
    ["Port", emu.port],
    ["Endpoint", emu.endpoint ?? "—"],
    ["Region", emu.region ?? "—"],
    ["Run folder", emu.runDir],
  ]
  if (emu.managed.pid) {
    rows.push(["PID", emu.managed.pid])
  }
  if (emu.managed.started) {
    rows.push(["Started", formatDate(emu.managed.started)])
  }
  if (emu.managed.error) {
    rows.push(["Last run", emu.managed.error])
  }
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="break-all font-mono text-xs leading-5">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="text-muted-foreground text-sm">
        {mode === "external"
          ? "slipwork ui didn't start this emulator, so it won't stop it. Stop it where it was started."
          : mode === "unavailable"
            ? "aws-emulator isn't on slipwork ui's PATH; start it yourself, or pass --emulator-bin."
            : "An emulator started here stops when slipwork ui exits. Its state lives in memory."}
      </p>
    </div>
  )
}
