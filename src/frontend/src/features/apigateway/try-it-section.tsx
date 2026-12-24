import { useState } from "react"
import {
  type ApiGatewayApi,
  apiCurlExample,
  apiDefaultStage,
  apiInvokeUrl,
} from "@/api/apigateway/client"
import { useApiRoutes, useApiStages } from "@/api/apigateway/queries"
import type { RegionParams } from "@/api/types"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

/**
 * A curl command for each route at one stage, to run in a terminal. The app
 * itself sends nothing to the API: it reaches the instance only through calls.
 */
export function TryItSection({ where, api }: { where: RegionParams; api: ApiGatewayApi }) {
  const routes = useApiRoutes(where, api.id)
  const stages = useApiStages(where, api.id)
  const [picked, setPicked] = useState<string | undefined>(undefined)

  const stageNames = stages.data?.map((s) => s.name) ?? []
  // The stage picked, else $default, else the first one.
  const fallback = stageNames.includes(apiDefaultStage) ? apiDefaultStage : stageNames[0]
  const stage = picked && stageNames.includes(picked) ? picked : fallback
  const routeKeys = routes.data?.map((r) => r.key) ?? []

  let body: React.ReactNode
  if (!api.endpoint) {
    body = <p className="text-sm text-muted-foreground">The API has no endpoint.</p>
  } else if (stage === undefined) {
    body = (
      <p className="text-sm text-muted-foreground">Create a stage to serve the API, then try it.</p>
    )
  } else if (routeKeys.length === 0) {
    body = <p className="text-sm text-muted-foreground">Add a route to try.</p>
  } else {
    const invokeUrl = apiInvokeUrl(api.endpoint, stage)
    body = (
      <ul className="flex flex-col gap-2">
        {routeKeys.map((key) => (
          <li key={key} className="flex flex-col gap-1">
            <span className="font-mono text-xs text-muted-foreground">{key}</span>
            <pre className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs">
              {apiCurlExample(invokeUrl, key)}
            </pre>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <section aria-labelledby="try-it-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 id="try-it-title" className="font-heading font-medium">
          Try it with curl
        </h2>
        {stageNames.length > 1 && stage !== undefined && (
          <Select value={stage} onValueChange={(next) => setPicked(next ?? undefined)}>
            <SelectTrigger aria-label="Stage to try" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {stageNames.map((name) => (
                <SelectItem key={name} value={name} label={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        Run these in a terminal; the app doesn&apos;t send requests to the API itself. -k skips the
        certificate check, since curl doesn&apos;t trust the instance&apos;s certificate.
      </p>
      {body}
    </section>
  )
}
