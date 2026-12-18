import { useApiIntegrations, useDeleteApiIntegration } from "@/api/apigateway/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { errorMessage } from "@/lib/format"
import { CreateIntegrationDialog } from "./create-integration-dialog"
import { integrationLabel } from "./labels"

/** An API's integrations, with add and delete. API Gateway refuses to delete one a route uses. */
export function IntegrationsSection({ instance, apiId }: { instance: string; apiId: string }) {
  const integrations = useApiIntegrations(instance, apiId)
  const remove = useDeleteApiIntegration(instance, apiId)

  let body: React.ReactNode
  if (integrations.isPending) {
    body = <Skeleton className="h-8" />
  } else if (integrations.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list integrations</AlertTitle>
        <AlertDescription>{errorMessage(integrations.error)}</AlertDescription>
      </Alert>
    )
  } else if (integrations.data.length === 0) {
    body = (
      <p className="text-sm text-muted-foreground">
        No integrations yet. Add a Lambda function or a URL for routes to send requests to.
      </p>
    )
  } else {
    body = (
      <Table aria-label="Integrations">
        <TableHeader>
          <TableRow>
            <TableHead>Integration ID</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>URI</TableHead>
            <TableHead>Payload format</TableHead>
            <TableHead className="w-12">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {integrations.data.map((integration) => (
            <TableRow key={integration.id}>
              <TableCell className="font-mono text-xs">{integration.id}</TableCell>
              <TableCell>
                <Badge variant="outline">{integration.type}</Badge>
              </TableCell>
              <TableCell className="font-mono text-xs break-all">
                {integration.uri || "—"}
              </TableCell>
              <TableCell>{integration.payloadFormat || "—"}</TableCell>
              <TableCell>
                <ConfirmDelete
                  what={`integration ${integrationLabel(integration)}`}
                  description="Routes that use it must be deleted or changed first. This can't be undone."
                  onConfirm={() => remove.mutateAsync(integration.id)}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <section aria-labelledby="integrations-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id="integrations-title" className="font-heading font-medium">
          Integrations
        </h2>
        <CreateIntegrationDialog instance={instance} apiId={apiId} />
      </div>
      {body}
    </section>
  )
}
