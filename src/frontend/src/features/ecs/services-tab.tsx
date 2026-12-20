import { RotateCwIcon } from "lucide-react"
import { useState } from "react"

import type { Service } from "@/api/ecs/map"
import { useDeleteService, useServices, useUpdateService } from "@/api/ecs/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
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

/** A cluster's services: their counts and rollout, with the desired count and a redeploy in place. */
export function ServicesTab({ instance, cluster }: { instance: string; cluster: string }) {
  const services = useServices(instance, cluster)
  if (services.isPending) return <Skeleton className="h-24" />
  if (services.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t list services</AlertTitle>
        <AlertDescription>{errorMessage(services.error)}</AlertDescription>
      </Alert>
    )
  }
  if (services.data.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No services. A stack&apos;s FargateService puts one here; Run task runs a task on its own.
      </p>
    )
  }
  const stuck = services.data.some((s) => s.pending > 0 && s.running === 0)
  return (
    <div className="flex flex-col gap-3">
      {stuck && (
        <Alert>
          <AlertTitle>This release doesn&apos;t start a service&apos;s tasks</AlertTitle>
          <AlertDescription>
            They stay pending. Run task with a public IP runs a task definition&apos;s containers,
            for a few seconds.
          </AlertDescription>
        </Alert>
      )}
      <Table aria-label="Services">
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Task definition</TableHead>
            <TableHead className="text-right">Running / pending</TableHead>
            <TableHead>Desired</TableHead>
            <TableHead>Rollout</TableHead>
            <TableHead className="w-20">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {services.data.map((s) => (
            <ServiceRow key={s.arn} instance={instance} cluster={cluster} service={s} />
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function ServiceRow({
  instance,
  cluster,
  service,
}: {
  instance: string
  cluster: string
  service: Service
}) {
  const [desired, setDesired] = useState(String(service.desired))
  const update = useUpdateService(instance, cluster)
  const remove = useDeleteService(instance, cluster)
  const n = Number(desired)
  const ok = Number.isInteger(n) && n >= 0 && n !== service.desired
  return (
    <TableRow>
      <TableCell className="font-medium">{service.name}</TableCell>
      <TableCell>
        <Badge variant={service.status === "ACTIVE" ? "secondary" : "outline"}>
          {service.status}
        </Badge>
      </TableCell>
      <TableCell className="font-mono text-xs">{service.revision}</TableCell>
      <TableCell className="text-right tabular-nums">
        {service.running} / {service.pending}
      </TableCell>
      <TableCell>
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault()
            update.mutate({ name: service.name, change: { desired: n } })
          }}
        >
          <Input
            aria-label={`Desired tasks of ${service.name}`}
            type="number"
            min={0}
            className="w-20"
            value={desired}
            onValueChange={(value) => setDesired(value)}
          />
          <Button type="submit" size="sm" variant="outline" disabled={!ok || update.isPending}>
            Set
          </Button>
        </form>
        {update.isError && <p className="text-xs text-destructive">{errorMessage(update.error)}</p>}
      </TableCell>
      <TableCell className="text-sm">{service.rollout ?? "—"}</TableCell>
      <TableCell>
        <div className="flex justify-end gap-1">
          <ConfirmButton
            trigger={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Force a new deployment of ${service.name}`}
              />
            }
            title={`Force a new deployment of ${service.name}?`}
            description="Its tasks are replaced with new ones of the same revision, pulling the image again."
            confirmLabel="Deploy"
            agentConfirm={`Replaces every task of service ${service.name}`}
            done={`Started a new deployment of ${service.name}`}
            failed={`Couldn't deploy ${service.name}`}
            onConfirm={() =>
              update.mutateAsync({ name: service.name, change: { forceNewDeployment: true } })
            }
          >
            <RotateCwIcon />
          </ConfirmButton>
          <ConfirmDelete
            what={`service "${service.name}"`}
            description="Its tasks are stopped first."
            onConfirm={() => remove.mutateAsync(service.name)}
          />
        </div>
      </TableCell>
    </TableRow>
  )
}
