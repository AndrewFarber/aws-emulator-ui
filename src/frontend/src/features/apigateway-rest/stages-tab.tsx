import { useDeployments, useStages } from "@/api/apigateway-rest/queries"
import { stageUrl } from "@/api/apigateway-rest/requests"
import { CopyButton } from "@/components/copy-button"
import { useInstanceChoice } from "@/components/instance-provider"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { errorMessage, formatDate } from "@/lib/format"

/** An API's stages, each with its invoke URL and the deployment it serves; then every deployment. */
export function StagesTab({ instance, apiId }: { instance: string; apiId: string }) {
  const stages = useStages(instance, apiId)
  const deployments = useDeployments(instance, apiId)
  const endpoint = useInstanceChoice().current?.endpoint
  if (stages.isPending || deployments.isPending) return <Skeleton className="h-24" />
  const error = stages.error ?? deployments.error
  if (error || !stages.data || !deployments.data) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t read the stages</AlertTitle>
        <AlertDescription>{errorMessage(error)}</AlertDescription>
      </Alert>
    )
  }
  const latest = deployments.data[0]?.id
  const when = new Map(deployments.data.map((d) => [d.id, d.created]))
  return (
    <div className="flex flex-col gap-6">
      {stages.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">No stages: Deploy makes one.</p>
      ) : (
        <Table aria-label="Stages">
          <TableHeader>
            <TableRow>
              <TableHead>Stage</TableHead>
              <TableHead>Invoke URL</TableHead>
              <TableHead>Deployment</TableHead>
              <TableHead>Variables</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {stages.data.map((s) => {
              const url = endpoint ? stageUrl(endpoint, apiId, s.name) : undefined
              const deployedAt = when.get(s.deploymentId)
              return (
                <TableRow key={s.name}>
                  <TableCell className="font-medium">{s.name}</TableCell>
                  <TableCell className="font-mono text-xs">
                    {url && (
                      <span className="flex items-center gap-1">
                        {url}
                        <CopyButton text={url} what={`invoke URL of ${s.name}`} />
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    <span className="font-mono text-xs">{s.deploymentId}</span>
                    {deployedAt && ` · ${formatDate(deployedAt)}`}
                    {s.deploymentId !== latest && (
                      <span className="text-muted-foreground"> · not the latest</span>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {Object.entries(s.variables)
                      .map(([k, v]) => `${k}=${v}`)
                      .join(" ") || "—"}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}
      <section aria-labelledby="deployments-title" className="flex flex-col gap-2">
        <h2 id="deployments-title" className="font-medium">
          Deployments
        </h2>
        {deployments.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">None yet.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {deployments.data.map((d) => (
              <li key={d.id}>
                <span className="font-mono text-xs">{d.id}</span>
                {d.created && ` · ${formatDate(d.created)}`}
                {d.description && <span className="text-muted-foreground"> · {d.description}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
