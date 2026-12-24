import { AppWindowIcon } from "lucide-react"
import { useAppClients, useDeleteAppClient } from "@/api/cognito/queries"
import type { RegionParams } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { ConfirmDelete } from "@/components/confirm-delete"
import { ListSkeleton } from "@/components/list-skeleton"
import { Badge } from "@/components/ui/badge"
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
import { CreateAppClientDialog } from "./create-app-client-dialog"

/** A pool's app clients: what each allows, with creating and deleting them. */
export function AppClientsTab({ where, pool }: { where: RegionParams; pool: string }) {
  const clients = useAppClients(where, pool)
  const deleteClient = useDeleteAppClient(where, pool)

  let body: React.ReactNode
  if (clients.isPending) {
    body = <ListSkeleton />
  } else if (clients.isError) {
    body = <CallFailed error={clients.error}>Couldn't list app clients</CallFailed>
  } else if (clients.data.length === 0) {
    body = (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <AppWindowIcon />
          </EmptyMedia>
          <EmptyTitle>No app clients yet</EmptyTitle>
          <EmptyDescription>Signing in needs one: create it here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  } else {
    body = (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Client ID</TableHead>
            <TableHead>Secret</TableHead>
            <TableHead>Auth flows</TableHead>
            <TableHead>Created</TableHead>
            <TableHead className="w-12">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {clients.data.map((client) => (
            <TableRow key={client.id}>
              <TableCell className="font-medium">{client.name}</TableCell>
              <TableCell className="font-mono text-xs">{client.id}</TableCell>
              <TableCell>
                {client.hasSecret ? (
                  <Badge variant="secondary">Has secret</Badge>
                ) : (
                  <Badge variant="outline">None</Badge>
                )}
              </TableCell>
              <TableCell>
                <div className="flex flex-wrap gap-1">
                  {client.authFlows.map((flow) => (
                    <Badge key={flow} variant="outline" className="font-mono">
                      {flow}
                    </Badge>
                  ))}
                </div>
              </TableCell>
              <TableCell className="text-muted-foreground">
                {client.created ? formatDate(client.created) : "—"}
              </TableCell>
              <TableCell>
                <ConfirmDelete
                  what={`app client "${client.name}"`}
                  description="Apps using its client ID can no longer sign in."
                  onConfirm={() => deleteClient.mutateAsync(client.id)}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <CreateAppClientDialog where={where} pool={pool} />
      </div>
      {body}
    </div>
  )
}
