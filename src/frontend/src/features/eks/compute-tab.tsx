import { useState } from "react"

import { behind, scalingProblem } from "@/api/eks/connect"
import type { Cluster, Nodegroup } from "@/api/eks/map"
import { useFargateProfiles, useNodegroups, useScale } from "@/api/eks/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** The cluster's node groups, each scaled in place, and its Fargate profiles. */
export function ComputeTab({ instance, cluster }: { instance: string; cluster: Cluster }) {
  const nodegroups = useNodegroups(instance, cluster.name)
  const profiles = useFargateProfiles(instance, cluster.name)
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="nodegroups-title" className="flex flex-col gap-3">
        <h2 id="nodegroups-title" className="font-medium">
          Node groups
        </h2>
        {nodegroups.isPending && <Skeleton className="h-24" />}
        {nodegroups.isError && (
          <Alert variant="destructive">
            <AlertTitle>Couldn&apos;t read the node groups</AlertTitle>
            <AlertDescription>{errorMessage(nodegroups.error)}</AlertDescription>
          </Alert>
        )}
        {nodegroups.data?.length === 0 && <p className="text-sm text-muted-foreground">None.</p>}
        {nodegroups.data?.map((n) => (
          <NodegroupCard key={n.name} instance={instance} cluster={cluster} nodegroup={n} />
        ))}
      </section>
      <section aria-labelledby="fargate-title" className="flex flex-col gap-2">
        <h2 id="fargate-title" className="font-medium">
          Fargate profiles
        </h2>
        <p className="text-sm text-muted-foreground">
          {profiles.data?.length ? profiles.data.join(", ") : "None."} This release doesn&apos;t
          create a stack&apos;s AWS::EKS::FargateProfile, and wants a private subnet for one.
        </p>
      </section>
    </div>
  )
}

function NodegroupCard({
  instance,
  cluster,
  nodegroup,
}: {
  instance: string
  cluster: Cluster
  nodegroup: Nodegroup
}) {
  const [min, setMin] = useState(String(nodegroup.min))
  const [desired, setDesired] = useState(String(nodegroup.desired))
  const [max, setMax] = useState(String(nodegroup.max))
  const scale = useScale(instance, cluster.name)
  const sizes = { min: Number(min), desired: Number(desired), max: Number(max) }
  const problem = scalingProblem(sizes.min, sizes.desired, sizes.max)
  const changed =
    sizes.min !== nodegroup.min ||
    sizes.desired !== nodegroup.desired ||
    sizes.max !== nodegroup.max

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await scale.mutateAsync({ nodegroup: nodegroup.name, sizes })
    } catch {
      return // shown under the form
    }
    toast.success(`Scaling ${nodegroup.name}`)
  }

  return (
    <section
      aria-label={`Node group ${nodegroup.name}`}
      className="flex flex-col gap-2 rounded-lg border p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{nodegroup.name}</span>
        <Badge variant={nodegroup.status === "ACTIVE" ? "secondary" : "outline"}>
          {nodegroup.status}
        </Badge>
        <span className="text-sm text-muted-foreground">
          {nodegroup.instanceTypes.join(", ")}
          {nodegroup.amiType && ` · ${nodegroup.amiType}`}
          {nodegroup.capacityType && ` · ${nodegroup.capacityType.toLowerCase().replace("_", " ")}`}
          {nodegroup.version && ` · Kubernetes ${nodegroup.version}`}
        </span>
        {behind(nodegroup.version, cluster.version) && (
          <Badge variant="outline">behind the cluster&apos;s {cluster.version}</Badge>
        )}
      </div>
      {Object.keys(nodegroup.labels).length > 0 && (
        <p className="font-mono text-xs text-muted-foreground">
          {Object.entries(nodegroup.labels)
            .map(([k, v]) => `${k}=${v}`)
            .join(" ")}
        </p>
      )}
      {nodegroup.issues.map((i) => (
        <p key={i.code} className="text-sm text-destructive">
          {i.code}: {i.message}
        </p>
      ))}
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
        {[
          { label: "Minimum", value: min, set: setMin },
          { label: "Desired", value: desired, set: setDesired },
          { label: "Maximum", value: max, set: setMax },
        ].map((f) => (
          <Field key={f.label} className="w-24">
            <FieldLabel htmlFor={`${nodegroup.name}-${f.label}`}>{f.label}</FieldLabel>
            <Input
              id={`${nodegroup.name}-${f.label}`}
              type="number"
              min={0}
              value={f.value}
              onValueChange={(v) => f.set(v)}
            />
          </Field>
        ))}
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={!changed || problem !== undefined || scale.isPending}
        >
          Save scaling
        </Button>
      </form>
      {changed && problem && <FieldError>{problem}</FieldError>}
      {scale.isError && <FieldError>{errorMessage(scale.error)}</FieldError>}
    </section>
  )
}
