import { BracesIcon } from "lucide-react"
import { useState } from "react"
import { useDistributionConfigJson } from "@/api/cloudfront/queries"
import type { RegionParams } from "@/api/types"
import { CopyButton } from "@/components/copy-button"
import { Button } from "@/components/ui/button"
import { errorMessage } from "@/lib/format"

/** The distribution's whole configuration as JSON, to read and copy: what a stack wrote. */
export function ConfigJson({ where, id }: { where: RegionParams; id: string }) {
  const [open, setOpen] = useState(false)
  const json = useDistributionConfigJson(where, id, open)
  return (
    <section aria-labelledby="config-json-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id="config-json-title" className="font-heading font-medium">
          Configuration
        </h2>
        <div className="flex items-center gap-1">
          {open && json.data && <CopyButton text={json.data} what="distribution's configuration" />}
          <Button variant="outline" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <BracesIcon data-icon="inline-start" />
            {open ? "Hide JSON" : "Show JSON"}
          </Button>
        </div>
      </div>
      {open && json.isError && (
        <p className="text-sm text-destructive">{errorMessage(json.error)}</p>
      )}
      {open && (
        <pre className="max-h-96 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs">
          {json.data ?? "…"}
        </pre>
      )}
    </section>
  )
}
