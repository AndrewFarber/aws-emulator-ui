import { Link } from "@tanstack/react-router"
import {
  useAllowInvoke,
  useApiIntegrations,
  useDeleteApiIntegration,
  useInvokeAllowed,
} from "@/api/apigateway/queries"
import { lambdaFunctionName } from "@/api/lambda/map"
import type { RegionParams } from "@/api/types"

import { CallFailed } from "@/components/call-failed"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { functionArnOf } from "../../api/lambda/invoke-permission"
import { CreateIntegrationDialog } from "./create-integration-dialog"
import { integrationLabel } from "./labels"

/**
 * Whether a Lambda integration's function lets this API invoke it, with its
 * page linked. The instance enforces the function's policy: without the
 * statement every call through it answers 500. Allow adds it.
 */
function PermissionCell({
  where,
  apiId,
  uri,
}: {
  where: RegionParams
  apiId: string
  uri: string
}) {
  const functionArn = functionArnOf(uri)
  if (!functionArn) return <span className="text-muted-foreground">—</span>
  return <FunctionPermission where={where} apiId={apiId} functionArn={functionArn} />
}

function FunctionPermission({
  where,
  apiId,
  functionArn,
}: {
  where: RegionParams
  apiId: string
  functionArn: string
}) {
  const allowed = useInvokeAllowed(where, apiId, functionArn)
  const allow = useAllowInvoke(where, apiId)
  const name = lambdaFunctionName(functionArn) ?? functionArn

  async function onAllow() {
    try {
      await allow.mutateAsync(functionArn)
    } catch (err) {
      toast.error(`Couldn't let the API invoke ${name}`, { description: errorMessage(err) })
      return
    }
    toast.success(`The API may now invoke ${name}`)
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <Link
        to="/lambda/$fn"
        params={{ fn: name }}
        className="font-mono text-xs underline-offset-4 hover:underline"
      >
        {name}
      </Link>
      {allowed.isPending && <Skeleton className="h-5 w-20" />}
      {allowed.isError && (
        <span className="text-xs text-muted-foreground">Couldn&apos;t check</span>
      )}
      {allowed.data === true && <Badge variant="secondary">Allowed</Badge>}
      {allowed.data === false && (
        <div className="flex flex-wrap items-center gap-1">
          <Badge variant="destructive" title="Calls through it answer 500 Internal Server Error">
            Not allowed
          </Badge>
          <Button
            variant="outline"
            size="sm"
            disabled={allow.isPending}
            aria-label={`Allow the API to invoke ${name}`}
            onClick={() => void onAllow()}
          >
            Allow
          </Button>
        </div>
      )}
    </div>
  )
}

/** An API's integrations, with add and delete. API Gateway refuses to delete one a route uses. */
export function IntegrationsSection({ where, apiId }: { where: RegionParams; apiId: string }) {
  const integrations = useApiIntegrations(where, apiId)
  const remove = useDeleteApiIntegration(where, apiId)

  let body: React.ReactNode
  if (integrations.isPending) {
    body = <Skeleton className="h-8" />
  } else if (integrations.isError) {
    body = <CallFailed error={integrations.error}>Couldn't list integrations</CallFailed>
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
            <TableHead>Permission</TableHead>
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
                <PermissionCell where={where} apiId={apiId} uri={integration.uri} />
              </TableCell>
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
        <CreateIntegrationDialog where={where} apiId={apiId} />
      </div>
      {body}
    </section>
  )
}
