import { useNavigate } from "@tanstack/react-router"
import { GlobeIcon } from "lucide-react"

import { useDistributions } from "@/api/cloudfront/queries"
import { CallFailed } from "@/components/call-failed"
import { useHealthyInstance } from "@/components/instance-provider"
import { ListSkeleton } from "@/components/list-skeleton"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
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
import { CreateDistributionDialog } from "./create-distribution-dialog"
import { DeleteDistributionButton } from "./delete-distribution-button"
import { DistributionEnabledBadge, DistributionStatusBadge } from "./labels"

/** CloudFront: the distributions, with create and delete. */
export function DistributionsPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openDistribution = (distribution: string) =>
    navigate({ to: "/cloudfront/distributions/$distribution", params: { distribution } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="distributions-title">
      <PageBreadcrumb crumbs={[{ label: "CloudFront" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="distributions-title" className="font-heading text-lg font-medium">
          Distributions
        </h1>
        {instance && <CreateDistributionDialog instance={instance} onCreated={openDistribution} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <DistributionTable instance={instance} onOpen={openDistribution} />}
    </section>
  )
}

function DistributionTable({
  instance,
  onOpen,
}: {
  instance: string
  onOpen: (distribution: string) => void
}) {
  const distributions = useDistributions(instance)

  if (distributions.isPending) {
    return <ListSkeleton />
  }
  if (distributions.isError) {
    return <CallFailed error={distributions.error}>Couldn't list distributions</CallFailed>
  }
  if (distributions.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <GlobeIcon />
          </EmptyMedia>
          <EmptyTitle>No distributions yet</EmptyTitle>
          <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table aria-label="Distributions">
      <TableHeader>
        <TableRow>
          <TableHead>ID</TableHead>
          <TableHead>Domain name</TableHead>
          <TableHead>Origins</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>State</TableHead>
          <TableHead>Comment</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {distributions.data.map((d) => (
          <TableRow key={d.id}>
            <TableCell>
              <Button
                variant="link"
                className="h-auto px-0 font-mono text-xs"
                onClick={() => onOpen(d.id)}
              >
                {d.id}
              </Button>
            </TableCell>
            <TableCell className="font-mono text-xs break-all">{d.domainName}</TableCell>
            <TableCell className="font-mono text-xs break-all whitespace-pre-line">
              {d.originDomains.join("\n")}
            </TableCell>
            <TableCell>
              <DistributionStatusBadge status={d.status} />
            </TableCell>
            <TableCell>
              <DistributionEnabledBadge enabled={d.enabled} />
            </TableCell>
            <TableCell className="text-muted-foreground">{d.comment || "—"}</TableCell>
            <TableCell>
              <DeleteDistributionButton instance={instance} id={d.id} enabled={d.enabled} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
