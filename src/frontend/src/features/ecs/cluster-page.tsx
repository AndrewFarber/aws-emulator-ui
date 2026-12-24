import { useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { Trash2Icon } from "lucide-react"
import { useCluster, useDeleteCluster } from "@/api/ecs/queries"
import type { RegionParams } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { ConfirmButton } from "@/components/confirm-button"
import { useWhere } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { type ClusterTab, clusterTabs, isClusterTab } from "./cluster-tabs"
import { RunTaskDialog } from "./run-task-dialog"
import { ServicesTab } from "./services-tab"
import { TasksTab } from "./tasks-tab"

/** One cluster: its counts above tabs for its services and its tasks. */
export function ClusterPage() {
  const where = useWhere()
  const { cluster } = useParams({ from: "/ecs/clusters/$cluster" })
  const tab = useSearch({ from: "/ecs/clusters/$cluster", select: (s) => s.tab ?? "services" })
  const navigate = useNavigate()
  const openList = () => navigate({ to: "/ecs/clusters" })
  const show = (next: ClusterTab) =>
    navigate({
      to: "/ecs/clusters/$cluster",
      params: { cluster },
      search: next === "services" ? {} : { tab: next },
      replace: true,
    })
  const openTask = (task: string) =>
    navigate({ to: "/ecs/clusters/$cluster/tasks/$task", params: { cluster, task } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="cluster-title">
      <PageBreadcrumb
        crumbs={[{ label: "ECS" }, { label: "Clusters", onOpen: openList }, { label: cluster }]}
      />
      <ClusterView
        where={where}
        name={cluster}
        tab={tab}
        onTab={show}
        onOpenTask={openTask}
        onDeleted={openList}
      />
    </section>
  )
}

function ClusterView({
  where,
  name,
  tab,
  onTab,
  onOpenTask,
  onDeleted,
}: {
  where: RegionParams
  name: string
  tab: ClusterTab
  onTab: (tab: ClusterTab) => void
  onOpenTask: (id: string) => void
  onDeleted: () => void
}) {
  const cluster = useCluster(where, name)
  const remove = useDeleteCluster(where)
  if (cluster.isPending) return <Skeleton className="h-24" />
  if (cluster.isError) {
    return <CallFailed error={cluster.error}>Couldn&apos;t open cluster {name}</CallFailed>
  }
  const c = cluster.data
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <h1 id="cluster-title" className="font-heading text-lg font-medium">
              {name}
            </h1>
            <Badge variant={c.status === "ACTIVE" ? "secondary" : "outline"}>{c.status}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {c.services} services · {c.running} running · {c.pending} pending tasks
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <RunTaskDialog where={where} cluster={name} onStarted={onOpenTask} />
          <ConfirmButton
            trigger={<Button variant="destructive" />}
            title={`Delete cluster ${name}?`}
            description="ECS refuses while it has services or tasks."
            confirmLabel="Delete"
            agentConfirm={`Permanently deletes cluster ${name}`}
            done={`Deleted cluster ${name}`}
            failed={`Couldn't delete cluster ${name}`}
            onConfirm={async () => {
              await remove.mutateAsync(name)
              onDeleted()
            }}
          >
            <Trash2Icon data-icon="inline-start" />
            Delete cluster
          </ConfirmButton>
        </div>
      </div>
      <Tabs value={tab} onValueChange={(next) => isClusterTab(next) && onTab(next)}>
        <TabsList aria-label="Cluster tabs">
          {clusterTabs.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="services" className="pt-3">
          <ServicesTab where={where} cluster={name} />
        </TabsContent>
        <TabsContent value="tasks" className="pt-3">
          <TasksTab where={where} cluster={name} onOpen={onOpenTask} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
