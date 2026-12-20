import { useNavigate } from "@tanstack/react-router"
import { ShipWheelIcon } from "lucide-react"

import { useClusters } from "@/api/eks/queries"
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

export function EksClustersPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const open = (cluster: string) => navigate({ to: "/eks/clusters/$cluster", params: { cluster } })
  return (
    <section className="flex flex-col gap-4" aria-labelledby="eks-clusters-title">
      <PageBreadcrumb crumbs={[{ label: "EKS" }, { label: "Clusters" }]} />
      <h1 id="eks-clusters-title" className="font-heading text-lg font-medium">
        EKS clusters
      </h1>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <ClusterList instance={instance} onOpen={open} />}
    </section>
  )
}

function ClusterList({ instance, onOpen }: { instance: string; onOpen: (name: string) => void }) {
  const clusters = useClusters(instance)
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
            <ShipWheelIcon />
          </EmptyMedia>
          <EmptyTitle>No clusters yet</EmptyTitle>
          <EmptyDescription>
            Deploy a stack that has one (the CDK&apos;s aws_eks_v2 makes it natively), or make one
            in the generic console.
          </EmptyDescription>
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
          <TableHead>Kubernetes</TableHead>
          <TableHead>Endpoint</TableHead>
          <TableHead>Created</TableHead>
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
            <TableCell className="text-sm">
              {c.version}
              {c.platformVersion && (
                <span className="text-muted-foreground"> · {c.platformVersion}</span>
              )}
            </TableCell>
            <TableCell className="font-mono text-xs">{c.endpoint ?? "—"}</TableCell>
            <TableCell className="text-sm">{c.created ? formatDate(c.created) : "—"}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
