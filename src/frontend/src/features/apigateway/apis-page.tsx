import { useNavigate } from "@tanstack/react-router"
import { NetworkIcon } from "lucide-react"

import { useApiGatewayApis, useDeleteApiGatewayApi } from "@/api/apigateway/queries"
import { CallFailed } from "@/components/call-failed"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { ListSkeleton } from "@/components/list-skeleton"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatDate } from "@/lib/format"
import { CreateApiDialog } from "./create-api-dialog"

/** What deleting an API takes with it. */
export const deleteApiDescription =
  "Its routes, integrations, stages and deployments go with it. This can't be undone."

/** API Gateway: the APIs, with create and delete. */
export function ApisPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openApi = (api: string) => navigate({ to: "/apigateway/$api", params: { api } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="apis-title">
      <PageBreadcrumb crumbs={[{ label: "API Gateway" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="apis-title" className="font-heading text-lg font-medium">
          HTTP APIs
        </h1>
        {instance && <CreateApiDialog instance={instance} onCreated={openApi} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <ApiTable instance={instance} onOpen={openApi} />}
    </section>
  )
}

function ApiTable({ instance, onOpen }: { instance: string; onOpen: (api: string) => void }) {
  const apis = useApiGatewayApis(instance)
  const remove = useDeleteApiGatewayApi(instance)

  if (apis.isPending) {
    return <ListSkeleton />
  }
  if (apis.isError) {
    return <CallFailed error={apis.error}>Couldn't list APIs</CallFailed>
  }
  if (apis.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <NetworkIcon />
          </EmptyMedia>
          <EmptyTitle>No APIs yet</EmptyTitle>
          <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Protocol</TableHead>
          <TableHead>API ID</TableHead>
          <TableHead>Endpoint</TableHead>
          <TableHead>Created</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {apis.data.map((api) => (
          <TableRow key={api.id}>
            <TableCell>
              <Button variant="link" className="h-auto px-0" onClick={() => onOpen(api.id)}>
                {api.name}
              </Button>
            </TableCell>
            <TableCell>
              <Badge variant="outline">{api.protocol}</Badge>
            </TableCell>
            <TableCell className="font-mono text-xs">{api.id}</TableCell>
            <TableCell className="font-mono text-xs break-all">{api.endpoint || "—"}</TableCell>
            <TableCell className="text-muted-foreground">{formatDate(api.created)}</TableCell>
            <TableCell>
              <ConfirmDelete
                what={`API ${api.name}`}
                description={deleteApiDescription}
                onConfirm={() => remove.mutateAsync(api.id)}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
