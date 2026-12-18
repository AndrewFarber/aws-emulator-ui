import { useApiDeployments } from "@/api/apigateway/queries"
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

/** An API's deployments, newest first. A stage's Deploy button adds one. */
export function DeploymentsSection({ instance, apiId }: { instance: string; apiId: string }) {
  const deployments = useApiDeployments(instance, apiId)

  let body: React.ReactNode
  if (deployments.isPending) {
    body = <Skeleton className="h-8" />
  } else if (deployments.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list deployments</AlertTitle>
        <AlertDescription>{errorMessage(deployments.error)}</AlertDescription>
      </Alert>
    )
  } else if (deployments.data.length === 0) {
    body = (
      <p className="text-sm text-muted-foreground">
        No deployments yet. A stage that deploys automatically gets one with each change; deploy to
        any other stage from its row.
      </p>
    )
  } else {
    body = (
      <Table aria-label="Deployments">
        <TableHeader>
          <TableRow>
            <TableHead>Deployment ID</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Automatic</TableHead>
            <TableHead>Created</TableHead>
            <TableHead>Description</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {deployments.data.map((d) => (
            <TableRow key={d.id}>
              <TableCell className="font-mono text-xs">{d.id}</TableCell>
              <TableCell>{d.status || "—"}</TableCell>
              <TableCell>{d.autoDeployed ? "Yes" : "No"}</TableCell>
              <TableCell className="text-muted-foreground">{formatDate(d.created)}</TableCell>
              <TableCell className="max-w-64 truncate text-muted-foreground">
                {d.description || "—"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <section aria-labelledby="deployments-title" className="flex flex-col gap-3">
      <h2 id="deployments-title" className="font-heading font-medium">
        Deployments
      </h2>
      {body}
    </section>
  )
}
