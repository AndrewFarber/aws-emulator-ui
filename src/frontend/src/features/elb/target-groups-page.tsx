import { useState } from "react"

import { reasonLabel, type TargetGroup } from "@/api/elb/map"
import {
  useDeleteTargetGroup,
  useDeregisterTarget,
  useRegisterTarget,
  useTargetGroups,
  useTargetHealth,
} from "@/api/elb/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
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
import { errorMessage } from "@/lib/format"

/** Every target group with its targets, their health and why, read again every 5 s. */
export function TargetGroupsPage() {
  const instance = useHealthyInstance()
  return (
    <section className="flex flex-col gap-4" aria-labelledby="groups-title">
      <PageBreadcrumb crumbs={[{ label: "ELB" }, { label: "Target groups" }]} />
      <h1 id="groups-title" className="font-heading text-lg font-medium">
        Target groups
      </h1>
      {instance && <GroupList instance={instance} />}
    </section>
  )
}

function GroupList({ instance }: { instance: string }) {
  const groups = useTargetGroups(instance)
  const remove = useDeleteTargetGroup(instance)
  if (groups.isPending) return <Skeleton className="h-24" />
  if (groups.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t list target groups</AlertTitle>
        <AlertDescription>{errorMessage(groups.error)}</AlertDescription>
      </Alert>
    )
  }
  if (groups.data.length === 0)
    return <p className="text-sm text-muted-foreground">No target groups.</p>
  return (
    <div className="flex flex-col gap-6">
      {groups.data.map((g) => (
        <section key={g.arn} aria-label={`Target group ${g.name}`} className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-medium">{g.name}</h2>
            <span className="text-sm text-muted-foreground">
              {g.targetType}
              {g.protocol && ` · ${g.protocol}`}
              {g.port !== undefined && ` :${g.port}`}
              {g.healthCheck.enabled
                ? ` · health check ${g.healthCheck.path ?? ""}${g.healthCheck.matcher ? ` expects ${g.healthCheck.matcher}` : ""}`
                : " · health checks off"}
              {g.loadBalancers.length === 0 && " · no load balancer uses it"}
            </span>
            <ConfirmDelete
              what={`target group "${g.name}"`}
              description="Refused while a listener or rule forwards to it."
              onConfirm={() => remove.mutateAsync(g.arn)}
            />
          </div>
          <Targets instance={instance} group={g} />
        </section>
      ))}
    </div>
  )
}

function Targets({ instance, group }: { instance: string; group: TargetGroup }) {
  const health = useTargetHealth(instance, group.arn)
  const register = useRegisterTarget(instance, group.arn)
  const deregister = useDeregisterTarget(instance, group.arn)
  const [id, setId] = useState("")
  const [port, setPort] = useState("")
  const lambda = group.targetType === "lambda"
  return (
    <div className="flex flex-col gap-2">
      {health.isPending && <Skeleton className="h-10" />}
      {health.isError && <FieldError>{errorMessage(health.error)}</FieldError>}
      {health.data?.length === 0 && (
        <p className="text-sm text-muted-foreground">No targets registered.</p>
      )}
      {health.data && health.data.length > 0 && (
        <Table aria-label={`Targets of ${group.name}`}>
          <TableHeader>
            <TableRow>
              <TableHead>Target</TableHead>
              <TableHead>Health</TableHead>
              <TableHead>Why</TableHead>
              <TableHead className="w-24">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {health.data.map((t) => (
              <TableRow key={`${t.id}:${t.port ?? ""}`}>
                <TableCell className="font-mono text-xs">
                  {t.id}
                  {t.port !== undefined && `:${t.port}`}
                </TableCell>
                <TableCell>
                  <Badge
                    variant={
                      t.state === "healthy"
                        ? "secondary"
                        : t.state === "unhealthy"
                          ? "destructive"
                          : "outline"
                    }
                  >
                    {t.state}
                  </Badge>
                </TableCell>
                <TableCell className="text-sm" title={t.description}>
                  {reasonLabel(t.reason) ?? "—"}
                </TableCell>
                <TableCell>
                  <ConfirmButton
                    trigger={<Button variant="ghost" size="sm" />}
                    title={`Deregister ${t.id}?`}
                    description="It drains, then takes no more requests from this group."
                    confirmLabel="Deregister"
                    agentConfirm={`Deregisters target ${t.id} from ${group.name}`}
                    done={`Deregistered ${t.id}`}
                    failed={`Couldn't deregister ${t.id}`}
                    onConfirm={() =>
                      deregister.mutateAsync({
                        id: t.id,
                        ...(t.port !== undefined && { port: t.port }),
                      })
                    }
                  >
                    Deregister
                  </ConfirmButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          register.mutate(
            { id: id.trim(), ...(!lambda && port !== "" && { port: Number(port) }) },
            { onSuccess: () => setId("") },
          )
        }}
      >
        <Input
          aria-label={`Target to register in ${group.name}`}
          className="w-80 font-mono text-xs"
          spellCheck={false}
          placeholder={
            lambda
              ? "A function's ARN"
              : group.targetType === "ip"
                ? "An IP in the VPC"
                : "An instance ID"
          }
          value={id}
          onValueChange={(v) => setId(v)}
        />
        {!lambda && (
          <Input
            aria-label={`Port for the target in ${group.name}`}
            className="w-24"
            type="number"
            placeholder={String(group.port ?? "port")}
            value={port}
            onValueChange={(v) => setPort(v)}
          />
        )}
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={id.trim() === "" || register.isPending}
        >
          Register
        </Button>
        {register.isError && <FieldError>{errorMessage(register.error)}</FieldError>}
      </form>
    </div>
  )
}
