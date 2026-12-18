import { useNavigate, useParams } from "@tanstack/react-router"

import type { VpcSecurityGroup, VpcSecurityGroupRule } from "@/api/vpc/client"
import {
  useDeleteSecurityGroup,
  useRevokeSecurityGroupRule,
  useSecurityGroup,
  useSecurityGroupRules,
} from "@/api/vpc/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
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
import { portsLabel, protocolLabel } from "./labels"
import { RuleDialog } from "./rule-dialog"

/** One security group: its details and its inbound and outbound rules. */
export function SecurityGroupPage() {
  const instance = useHealthyInstance()
  const { group } = useParams({ from: "/vpc/security-groups/$group" })
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="group-title">
      <PageBreadcrumb
        crumbs={[
          { label: "Security groups", onOpen: () => navigate({ to: "/vpc/security-groups" }) },
          { label: group },
        ]}
      />
      {instance ? (
        <GroupView instance={instance} groupId={group} />
      ) : (
        <h1 id="group-title" className="font-heading text-lg font-medium break-all">
          {group}
        </h1>
      )}
    </section>
  )
}

function GroupView({ instance, groupId }: { instance: string; groupId: string }) {
  const details = useSecurityGroup(instance, groupId)
  const remove = useDeleteSecurityGroup(instance)
  const navigate = useNavigate()

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open security group {groupId}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const g = details.data

  async function deleteGroup() {
    await remove.mutateAsync(g.id)
    navigate({ to: "/vpc/security-groups" })
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <h1 id="group-title" className="font-heading text-lg font-medium break-all">
          {g.name}
        </h1>
        {!g.isDefault && (
          <ConfirmDelete
            what={`security group ${g.name}`}
            description="This can't be undone. EC2 refuses while another group's rule names it, or a network interface uses it."
            onConfirm={deleteGroup}
          />
        )}
      </div>
      <Details group={g} />
      <RulesSection instance={instance} group={g} />
    </div>
  )
}

function Details({ group }: { group: VpcSecurityGroup }) {
  const navigate = useNavigate()
  return (
    <section aria-labelledby="group-details-title" className="flex flex-col gap-3">
      <h2 id="group-details-title" className="font-heading font-medium">
        Details
      </h2>
      <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Group ID</dt>
        <dd className="flex items-center gap-2 font-mono text-xs">
          {group.id}
          {group.isDefault && <Badge variant="secondary">Default</Badge>}
        </dd>
        <dt className="text-muted-foreground">Description</dt>
        <dd>{group.description || "—"}</dd>
        <dt className="text-muted-foreground">VPC</dt>
        <dd>
          <Button
            variant="link"
            className="h-auto px-0 font-mono text-xs"
            aria-label={`Open VPC ${group.vpcId}`}
            onClick={() => navigate({ to: "/vpc/vpcs/$vpc", params: { vpc: group.vpcId } })}
          >
            {group.vpcId}
          </Button>
        </dd>
      </dl>
    </section>
  )
}

function RulesSection({ instance, group }: { instance: string; group: VpcSecurityGroup }) {
  const rules = useSecurityGroupRules(instance, group.id)

  if (rules.isPending) {
    return <Skeleton className="h-24" />
  }
  if (rules.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list rules</AlertTitle>
        <AlertDescription>{errorMessage(rules.error)}</AlertDescription>
      </Alert>
    )
  }
  const inbound = rules.data.filter((r) => !r.egress)
  const outbound = rules.data.filter((r) => r.egress)
  return (
    <>
      <RulesTable instance={instance} group={group} egress={false} rules={inbound} />
      <RulesTable instance={instance} group={group} egress={true} rules={outbound} />
    </>
  )
}

function RulesTable({
  instance,
  group,
  egress,
  rules,
}: {
  instance: string
  group: VpcSecurityGroup
  egress: boolean
  rules: VpcSecurityGroupRule[]
}) {
  const revoke = useRevokeSecurityGroupRule(instance, group.id)
  const title = egress ? "Outbound" : "Inbound"
  const titleId = egress ? "outbound-title" : "inbound-title"

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id={titleId} className="font-heading font-medium">
          {title} rules
        </h2>
        <RuleDialog instance={instance} groupId={group.id} vpcId={group.vpcId} egress={egress} />
      </div>
      {rules.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {egress ? "No outbound traffic is allowed." : "No inbound traffic is allowed."}
        </p>
      ) : (
        <Table aria-label={`${title} rules`}>
          <TableHeader>
            <TableRow>
              <TableHead>Protocol</TableHead>
              <TableHead>Ports</TableHead>
              <TableHead>{egress ? "Destination" : "Source"}</TableHead>
              <TableHead>Description</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rules.map((r) => (
              <TableRow key={r.id}>
                <TableCell>{protocolLabel(r.protocol)}</TableCell>
                <TableCell className="font-mono text-xs">{portsLabel(r)}</TableCell>
                <TableCell className="font-mono text-xs">{r.peer}</TableCell>
                <TableCell className="text-muted-foreground">{r.description || "—"}</TableCell>
                <TableCell>
                  <ConfirmDelete
                    what={`${egress ? "outbound" : "inbound"} rule ${r.id}`}
                    onConfirm={() => revoke.mutateAsync(r)}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  )
}
