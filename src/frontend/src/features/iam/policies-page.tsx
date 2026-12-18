import { useNavigate } from "@tanstack/react-router"
import { FileTextIcon } from "lucide-react"
import { useState } from "react"

import { useDeleteIamPolicy, useIamPolicies } from "@/api/iam/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { errorMessage, formatDate } from "@/lib/format"
import { CreatePolicyDialog } from "./create-policy-dialog"
import { cleanups, DeleteWithCleanupButton } from "./delete-with-cleanup-button"

/** Managed policies: this account's, and AWS's when asked. */
export function PoliciesPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const [includeAwsManaged, setIncludeAwsManaged] = useState(false)
  const openPolicy = (policy: string) =>
    navigate({ to: "/iam/policies/$policy", params: { policy } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="policies-title">
      <PageBreadcrumb crumbs={[{ label: "IAM" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="policies-title" className="font-heading text-lg font-medium">
          IAM policies
        </h1>
        {instance && <CreatePolicyDialog instance={instance} onCreated={openPolicy} />}
      </div>
      <div className="flex items-center gap-3 text-sm">
        <Switch
          aria-label="Include AWS managed policies"
          checked={includeAwsManaged}
          onCheckedChange={setIncludeAwsManaged}
        />
        <span>Include AWS managed policies</span>
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && (
        <PolicyTable
          instance={instance}
          includeAwsManaged={includeAwsManaged}
          onOpen={openPolicy}
        />
      )}
    </section>
  )
}

function PolicyTable({
  instance,
  includeAwsManaged,
  onOpen,
}: {
  instance: string
  includeAwsManaged: boolean
  onOpen: (policy: string) => void
}) {
  const policies = useIamPolicies(instance, includeAwsManaged)
  const remove = useDeleteIamPolicy(instance)

  if (policies.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (policies.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list policies</AlertTitle>
        <AlertDescription>{errorMessage(policies.error)}</AlertDescription>
      </Alert>
    )
  }
  if (policies.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileTextIcon />
          </EmptyMedia>
          <EmptyTitle>No customer managed policies yet</EmptyTitle>
          <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table aria-label="Policies">
      <TableHeader>
        <TableRow>
          <TableHead>Policy</TableHead>
          <TableHead>Default version</TableHead>
          <TableHead>Attachments</TableHead>
          <TableHead>Updated</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {policies.data.map((p) => (
          <TableRow key={p.arn}>
            <TableCell>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="link" className="h-auto px-0" onClick={() => onOpen(p.name)}>
                  {p.name}
                </Button>
                {p.awsManaged && <Badge variant="outline">AWS managed</Badge>}
              </div>
            </TableCell>
            <TableCell className="font-mono text-xs">{p.defaultVersion}</TableCell>
            <TableCell className="tabular-nums">{p.attachmentCount}</TableCell>
            <TableCell className="text-muted-foreground tabular-nums">
              {p.updated ? formatDate(p.updated) : "—"}
            </TableCell>
            <TableCell>
              {/* AWS's own policies can't be deleted. */}
              {!p.awsManaged && (
                <DeleteWithCleanupButton
                  what={`policy ${p.name}`}
                  {...cleanups.policy}
                  onConfirm={(removeAll) => remove.mutateAsync({ arn: p.arn, removeAll })}
                />
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
