import { useNavigate } from "@tanstack/react-router"
import { SplitIcon } from "lucide-react"

import { useDeleteLoadBalancer, useLoadBalancers } from "@/api/elb/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { CopyButton } from "@/components/copy-button"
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
import { errorMessage } from "@/lib/format"

export function LoadBalancersPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const open = (lb: string) => navigate({ to: "/elb/load-balancers/$lb", params: { lb } })
  return (
    <section className="flex flex-col gap-4" aria-labelledby="lbs-title">
      <PageBreadcrumb crumbs={[{ label: "ELB" }, { label: "Load balancers" }]} />
      <h1 id="lbs-title" className="font-heading text-lg font-medium">
        Load balancers
      </h1>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <LoadBalancerList instance={instance} onOpen={open} />}
    </section>
  )
}

function LoadBalancerList({
  instance,
  onOpen,
}: {
  instance: string
  onOpen: (name: string) => void
}) {
  const lbs = useLoadBalancers(instance)
  const remove = useDeleteLoadBalancer(instance)
  if (lbs.isPending) return <Skeleton className="h-16" />
  if (lbs.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t list load balancers</AlertTitle>
        <AlertDescription>{errorMessage(lbs.error)}</AlertDescription>
      </Alert>
    )
  }
  if (lbs.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <SplitIcon />
          </EmptyMedia>
          <EmptyTitle>No load balancers yet</EmptyTitle>
          <EmptyDescription>
            Deploy a stack that has one, or make one in the generic console.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table aria-label="Load balancers">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>State</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Address on this machine</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {lbs.data.map((l) => (
          <TableRow key={l.arn}>
            <TableCell>
              <Button variant="link" className="h-auto px-0" onClick={() => onOpen(l.name)}>
                {l.name}
              </Button>
            </TableCell>
            <TableCell>
              <Badge variant={l.state === "active" ? "secondary" : "outline"}>{l.state}</Badge>
            </TableCell>
            <TableCell className="text-sm">
              {l.type} · {l.scheme}
            </TableCell>
            <TableCell className="font-mono text-xs">
              <span className="flex items-center gap-1">
                {l.dnsName}
                <CopyButton text={l.dnsName} what={`address of ${l.name}`} />
              </span>
            </TableCell>
            <TableCell>
              <ConfirmDelete
                what={`load balancer "${l.name}"`}
                description="Its listeners and rules go with it; its target groups stay."
                onConfirm={() => remove.mutateAsync(l.arn)}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
