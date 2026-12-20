import { useNavigate } from "@tanstack/react-router"
import { BoxesIcon, PlusIcon } from "lucide-react"
import { useState } from "react"

import { useClusters, useCreateCluster, useDeleteCluster } from "@/api/ecs/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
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

export function ClustersPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const open = (cluster: string) => navigate({ to: "/ecs/clusters/$cluster", params: { cluster } })
  return (
    <section className="flex flex-col gap-4" aria-labelledby="clusters-title">
      <PageBreadcrumb crumbs={[{ label: "ECS" }, { label: "Clusters" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="clusters-title" className="font-heading text-lg font-medium">
          ECS clusters
        </h1>
        {instance && <CreateClusterDialog instance={instance} onCreated={open} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <ClusterList instance={instance} onOpen={open} />}
    </section>
  )
}

function ClusterList({ instance, onOpen }: { instance: string; onOpen: (name: string) => void }) {
  const clusters = useClusters(instance)
  const remove = useDeleteCluster(instance)
  if (clusters.isPending) return <Skeleton className="h-16" />
  if (clusters.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t list clusters</AlertTitle>
        <AlertDescription>{errorMessage(clusters.error)}</AlertDescription>
      </Alert>
    )
  }
  if (clusters.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BoxesIcon />
          </EmptyMedia>
          <EmptyTitle>No clusters yet</EmptyTitle>
          <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table aria-label="Clusters">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Services</TableHead>
          <TableHead className="text-right">Running tasks</TableHead>
          <TableHead className="text-right">Pending tasks</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {clusters.data.map((c) => (
          <TableRow key={c.arn}>
            <TableCell>
              <Button variant="link" className="h-auto px-0" onClick={() => onOpen(c.name)}>
                {c.name}
              </Button>
            </TableCell>
            <TableCell>
              <Badge variant={c.status === "ACTIVE" ? "secondary" : "outline"}>{c.status}</Badge>
            </TableCell>
            <TableCell className="text-right tabular-nums">{c.services}</TableCell>
            <TableCell className="text-right tabular-nums">{c.running}</TableCell>
            <TableCell className="text-right tabular-nums">{c.pending}</TableCell>
            <TableCell>
              <ConfirmDelete
                what={`cluster "${c.name}"`}
                description="ECS refuses while it has services or tasks."
                onConfirm={() => remove.mutateAsync(c.name)}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function CreateClusterDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (name: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const create = useCreateCluster(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      create.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const cluster = name.trim()
    try {
      await create.mutateAsync(cluster)
    } catch {
      return // shown under the form
    }
    toast.success(`Created cluster ${cluster}`)
    onOpenChange(false)
    onCreated(cluster)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create cluster
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create cluster</DialogTitle>
            <DialogDescription>For Fargate tasks, in {instance} only.</DialogDescription>
          </DialogHeader>
          <Field data-invalid={create.isError || undefined}>
            <FieldLabel htmlFor="cluster-name">Cluster name</FieldLabel>
            <Input
              id="cluster-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
            />
            {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={name.trim() === "" || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
