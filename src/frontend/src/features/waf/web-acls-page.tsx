import { useNavigate } from "@tanstack/react-router"
import { ShieldIcon } from "lucide-react"
import { useState } from "react"

import type { WafScope } from "@/api/waf/client"
import { useWafWebAcls } from "@/api/waf/queries"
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
import { CreateWebAclDialog } from "./create-web-acl-dialog"
import { DeleteWebAclButton } from "./delete-web-acl-button"
import { ScopeSelect, scopeLabel } from "./scope-select"

/** WAF: the web ACLs in one scope, with create and delete. */
export function WebAclsPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const [scope, setScope] = useState<WafScope>("REGIONAL")
  const openAcl = (acl: string) => navigate({ to: "/waf/acls/$acl", params: { acl } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="acls-title">
      <PageBreadcrumb crumbs={[{ label: "WAF" }]} />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 id="acls-title" className="font-heading text-lg font-medium">
          Web ACLs
        </h1>
        <div className="flex items-center gap-2">
          <ScopeSelect value={scope} onChange={setScope} />
          {instance && <CreateWebAclDialog instance={instance} scope={scope} onCreated={openAcl} />}
        </div>
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <AclTable instance={instance} scope={scope} onOpen={openAcl} />}
    </section>
  )
}

function AclTable({
  instance,
  scope,
  onOpen,
}: {
  instance: string
  scope: WafScope
  onOpen: (id: string) => void
}) {
  const acls = useWafWebAcls(instance, scope)

  if (acls.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (acls.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list web ACLs</AlertTitle>
        <AlertDescription>{errorMessage(acls.error)}</AlertDescription>
      </Alert>
    )
  }
  if (acls.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ShieldIcon />
          </EmptyMedia>
          <EmptyTitle>No {scopeLabel(scope)} web ACLs yet</EmptyTitle>
          <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table aria-label="Web ACLs">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>ID</TableHead>
          <TableHead>Description</TableHead>
          <TableHead className="text-right">Capacity used</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {acls.data.map((acl) => (
          <TableRow key={acl.id}>
            <TableCell>
              <Button variant="link" className="h-auto px-0" onClick={() => onOpen(acl.id)}>
                {acl.name}
              </Button>
            </TableCell>
            <TableCell className="font-mono text-xs">{acl.id}</TableCell>
            <TableCell className="max-w-64 truncate text-muted-foreground">
              {acl.description || "—"}
            </TableCell>
            <TableCell className="text-right tabular-nums">{acl.capacity} WCUs</TableCell>
            <TableCell>
              <DeleteWebAclButton instance={instance} acl={acl} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
