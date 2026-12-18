import { useNavigate } from "@tanstack/react-router"
import { ContainerIcon } from "lucide-react"

import { useEcrRepositories } from "@/api/ecr/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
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
import { errorMessage, formatDate } from "@/lib/format"
import { CreateRepositoryDialog } from "./create-repository-dialog"
import { DeleteRepositoryButton } from "./delete-repository-button"

/** Every ECR repository on the instance: create, open or delete one. */
export function RepositoriesPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openRepository = (repository: string) =>
    navigate({ to: "/ecr/$repository", params: { repository } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="repositories-title">
      <PageBreadcrumb crumbs={[{ label: "ECR" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="repositories-title" className="font-heading text-lg font-medium">
          ECR repositories
        </h1>
        {instance && <CreateRepositoryDialog instance={instance} onCreated={openRepository} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <RepositoryTable instance={instance} onOpen={openRepository} />}
    </section>
  )
}

function RepositoryTable({
  instance,
  onOpen,
}: {
  instance: string
  onOpen: (repository: string) => void
}) {
  const repositories = useEcrRepositories(instance)

  if (repositories.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (repositories.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list repositories</AlertTitle>
        <AlertDescription>{errorMessage(repositories.error)}</AlertDescription>
      </Alert>
    )
  }
  if (repositories.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ContainerIcon />
          </EmptyMedia>
          <EmptyTitle>No repositories yet</EmptyTitle>
          <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table aria-label="Repositories">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>URI</TableHead>
          <TableHead>Tags</TableHead>
          <TableHead>Scan on push</TableHead>
          <TableHead>Created</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {repositories.data.map((r) => (
          <TableRow key={r.arn}>
            <TableCell>
              <Button variant="link" className="h-auto px-0" onClick={() => onOpen(r.name)}>
                {r.name}
              </Button>
            </TableCell>
            <TableCell className="font-mono text-xs text-muted-foreground">{r.uri}</TableCell>
            <TableCell>
              <Badge variant="outline">
                {r.tagMutability === "IMMUTABLE" ? "Immutable" : "Mutable"}
              </Badge>
            </TableCell>
            <TableCell>{r.scanOnPush ? "On" : "Off"}</TableCell>
            <TableCell>{formatDate(r.created)}</TableCell>
            <TableCell>
              <DeleteRepositoryButton instance={instance} repository={r.name} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
