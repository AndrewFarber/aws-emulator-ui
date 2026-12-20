import { useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { ArrowUpCircleIcon, Trash2Icon } from "lucide-react"

import { nextMinor } from "@/api/eks/connect"
import type { Cluster } from "@/api/eks/map"
import { useCluster, useDeleteCluster, useUpgrade } from "@/api/eks/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { errorMessage } from "@/lib/format"
import { AccessTab } from "./access-tab"
import { AddonsTab } from "./addons-tab"
import { type EksTab, eksTabs, isEksTab } from "./cluster-tabs"
import { ComputeTab } from "./compute-tab"
import { OverviewTab } from "./overview-tab"
import { UpdatesTab } from "./updates-tab"

/** One cluster: how to connect, its compute, add-ons, access, and updates. */
export function EksClusterPage() {
  const instance = useHealthyInstance()
  const { cluster } = useParams({ from: "/eks/clusters/$cluster" })
  const tab = useSearch({ from: "/eks/clusters/$cluster", select: (s) => s.tab ?? "overview" })
  const navigate = useNavigate()
  const openList = () => navigate({ to: "/eks/clusters" })
  const show = (next: EksTab) =>
    navigate({
      to: "/eks/clusters/$cluster",
      params: { cluster },
      search: next === "overview" ? {} : { tab: next },
      replace: true,
    })
  return (
    <section className="flex flex-col gap-4" aria-labelledby="eks-cluster-title">
      <PageBreadcrumb
        crumbs={[{ label: "EKS" }, { label: "Clusters", onOpen: openList }, { label: cluster }]}
      />
      {instance ? (
        <ClusterView
          instance={instance}
          name={cluster}
          tab={tab}
          onTab={show}
          onDeleted={openList}
        />
      ) : (
        <h1 id="eks-cluster-title" className="font-heading text-lg font-medium">
          {cluster}
        </h1>
      )}
    </section>
  )
}

function ClusterView({
  instance,
  name,
  tab,
  onTab,
  onDeleted,
}: {
  instance: string
  name: string
  tab: EksTab
  onTab: (tab: EksTab) => void
  onDeleted: () => void
}) {
  const cluster = useCluster(instance, name)
  if (cluster.isPending) return <Skeleton className="h-32" />
  if (cluster.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t open cluster {name}</AlertTitle>
        <AlertDescription>{errorMessage(cluster.error)}</AlertDescription>
      </Alert>
    )
  }
  const c = cluster.data
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <h1 id="eks-cluster-title" className="font-heading text-lg font-medium">
              {name}
            </h1>
            <Badge variant={c.status === "ACTIVE" ? "secondary" : "outline"}>{c.status}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Kubernetes {c.version}
            {c.platformVersion && ` · ${c.platformVersion}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <UpgradeButton instance={instance} cluster={c} />
          <DeleteButton instance={instance} cluster={c} onDeleted={onDeleted} />
        </div>
      </div>
      <Tabs value={tab} onValueChange={(next) => isEksTab(next) && onTab(next)}>
        <TabsList aria-label="Cluster tabs">
          {eksTabs.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="overview" className="pt-3">
          <OverviewTab instance={instance} cluster={c} />
        </TabsContent>
        <TabsContent value="compute" className="pt-3">
          <ComputeTab instance={instance} cluster={c} />
        </TabsContent>
        <TabsContent value="addons" className="pt-3">
          <AddonsTab instance={instance} cluster={c} />
        </TabsContent>
        <TabsContent value="access" className="pt-3">
          <AccessTab instance={instance} cluster={c} />
        </TabsContent>
        <TabsContent value="updates" className="pt-3">
          <UpdatesTab instance={instance} cluster={c} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

/** Upgrades to the next minor version: EKS takes one at a time. */
function UpgradeButton({ instance, cluster }: { instance: string; cluster: Cluster }) {
  const upgrade = useUpgrade(instance, cluster.name)
  const next = nextMinor(cluster.version)
  if (!next || cluster.status !== "ACTIVE") return null
  return (
    <ConfirmButton
      trigger={<Button variant="outline" />}
      title={`Upgrade ${cluster.name} to Kubernetes ${next}?`}
      description="The control plane moves one minor version; node groups and add-ons stay where they are until updated. It can't go back."
      confirmLabel="Upgrade"
      agentConfirm={`Upgrades cluster ${cluster.name} to Kubernetes ${next}`}
      done={`Upgrading ${cluster.name} to ${next}`}
      failed={`Couldn't upgrade ${cluster.name}`}
      onConfirm={() => upgrade.mutateAsync(next)}
    >
      <ArrowUpCircleIcon data-icon="inline-start" />
      Upgrade to {next}
    </ConfirmButton>
  )
}

function DeleteButton({
  instance,
  cluster,
  onDeleted,
}: {
  instance: string
  cluster: Cluster
  onDeleted: () => void
}) {
  const remove = useDeleteCluster(instance)
  return (
    <ConfirmButton
      trigger={<Button variant="destructive" />}
      title={`Delete cluster ${cluster.name}?`}
      description="EKS refuses while it has node groups or Fargate profiles: delete those first."
      confirmLabel="Delete"
      agentConfirm={`Permanently deletes cluster ${cluster.name}`}
      done={`Deleting ${cluster.name}`}
      failed={`Couldn't delete ${cluster.name}`}
      onConfirm={async () => {
        await remove.mutateAsync(cluster.name)
        onDeleted()
      }}
    >
      <Trash2Icon data-icon="inline-start" />
      Delete
    </ConfirmButton>
  )
}
