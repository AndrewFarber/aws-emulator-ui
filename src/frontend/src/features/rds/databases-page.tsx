import { useNavigate } from "@tanstack/react-router"
import { DatabaseIcon } from "lucide-react"

import { useDbInstances } from "@/api/rds/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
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
import { CreateDatabaseDialog } from "./create-database-dialog"
import { DeleteDatabaseButton } from "./delete-database-button"
import { DbStatusBadge, endpointLabel, engineLabel } from "./labels"

/** Every RDS DB instance on the instance; create one, open one, or delete one. */
export function DatabasesPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openDatabase = (db: string) => navigate({ to: "/rds/databases/$db", params: { db } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="databases-title">
      <PageBreadcrumb crumbs={[{ label: "RDS" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="databases-title" className="font-heading text-lg font-medium">
          RDS databases
        </h1>
        {instance && <CreateDatabaseDialog instance={instance} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <DatabaseTable instance={instance} onOpen={openDatabase} />}
    </section>
  )
}

function DatabaseTable({ instance, onOpen }: { instance: string; onOpen: (db: string) => void }) {
  const databases = useDbInstances(instance)

  if (databases.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (databases.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list databases</AlertTitle>
        <AlertDescription>{errorMessage(databases.error)}</AlertDescription>
      </Alert>
    )
  }
  if (databases.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <DatabaseIcon />
          </EmptyMedia>
          <EmptyTitle>No databases yet</EmptyTitle>
          <EmptyDescription>
            Create a PostgreSQL, MySQL or MariaDB database here, or deploy a stack that has one. The
            emulator serves each one on a local port you can connect to with psql or mysql.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>DB identifier</TableHead>
          <TableHead>Engine</TableHead>
          <TableHead>Class</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Endpoint</TableHead>
          <TableHead className="text-right">Storage</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {databases.data.map((db) => (
          <TableRow key={db.identifier}>
            <TableCell>
              <Button variant="link" className="h-auto px-0" onClick={() => onOpen(db.identifier)}>
                {db.identifier}
              </Button>
            </TableCell>
            <TableCell>{engineLabel(db)}</TableCell>
            <TableCell className="font-mono text-xs">{db.instanceClass}</TableCell>
            <TableCell>
              <DbStatusBadge db={db} />
            </TableCell>
            <TableCell className="font-mono text-xs">{endpointLabel(db)}</TableCell>
            <TableCell className="text-right tabular-nums">{db.storageGb} GiB</TableCell>
            <TableCell>
              <DeleteDatabaseButton instance={instance} db={db} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
