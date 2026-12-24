import type { LambdaFunctionDetails } from "@/api/lambda/client"
import type { RegionParams } from "@/api/types"
import { formatDate, formatFileSize } from "@/lib/format"
import { EditConfigurationDialog } from "./edit-configuration-dialog"
import { runtimeLabel } from "./labels"
import { UpdateCodeDialog } from "./update-code-dialog"

/** A function's settings and environment variables, with the dialogs that change them. */
export function Configuration({ where, fn }: { where: RegionParams; fn: LambdaFunctionDetails }) {
  const rows = [
    { label: "ARN", value: fn.arn },
    { label: "Description", value: fn.description || "—" },
    { label: "Package type", value: fn.packageType },
    { label: "Runtime", value: runtimeLabel(fn) },
    { label: "Handler", value: fn.handler ?? "—" },
    { label: "Execution role", value: fn.role },
    { label: "Memory", value: `${fn.memory} MB` },
    { label: "Timeout", value: `${fn.timeout} s` },
    { label: "State", value: fn.stateReason ? `${fn.state} (${fn.stateReason})` : fn.state },
    {
      label: "Last update",
      value: fn.lastUpdateReason
        ? `${fn.lastUpdateStatus} (${fn.lastUpdateReason})`
        : fn.lastUpdateStatus || "—",
    },
    { label: "Last modified", value: fn.lastModified ? formatDate(fn.lastModified) : "—" },
    { label: "Log group", value: fn.logGroup },
  ]
  if (fn.packageType === "Image") {
    rows.push({ label: "Image URI", value: fn.imageUri ?? "—" })
  } else {
    rows.push({ label: "Code size", value: formatFileSize(fn.codeSize) })
  }
  const variables = Object.entries(fn.environment).sort(([a], [b]) => a.localeCompare(b))

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-2">
        <EditConfigurationDialog where={where} fn={fn} />
        <UpdateCodeDialog where={where} fn={fn} />
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 break-words">{row.value}</dd>
          </div>
        ))}
      </dl>
      <section aria-labelledby="environment-title" className="flex flex-col gap-2">
        <h3 id="environment-title" className="font-heading font-medium">
          Environment variables
        </h3>
        {variables.length === 0 ? (
          <p className="text-sm text-muted-foreground">None.</p>
        ) : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 font-mono text-xs">
            {variables.map(([key, value]) => (
              <div key={key} className="contents">
                <dt>{key}</dt>
                <dd className="min-w-0 break-all">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
    </div>
  )
}
