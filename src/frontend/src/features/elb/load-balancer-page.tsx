import { useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { Trash2Icon } from "lucide-react"

import type { LoadBalancer } from "@/api/elb/map"
import {
  useAttributes,
  useDeleteLoadBalancer,
  useListeners,
  useLoadBalancers,
  useTags,
} from "@/api/elb/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { errorMessage } from "@/lib/format"
import { isLbTab, type LbTab, lbTabs } from "./lb-tabs"
import { ListenersTab } from "./listeners-tab"
import { RouteTesterTab } from "./route-tester-tab"

/** One load balancer: where it listens, its rules, a route tester, its attributes and tags. */
export function LoadBalancerPage() {
  const instance = useHealthyInstance()
  const { lb } = useParams({ from: "/elb/load-balancers/$lb" })
  const tab = useSearch({ from: "/elb/load-balancers/$lb", select: (s) => s.tab ?? "listeners" })
  const navigate = useNavigate()
  const openList = () => navigate({ to: "/elb/load-balancers" })
  const show = (next: LbTab) =>
    navigate({
      to: "/elb/load-balancers/$lb",
      params: { lb },
      search: next === "listeners" ? {} : { tab: next },
      replace: true,
    })
  return (
    <section className="flex flex-col gap-4" aria-labelledby="lb-title">
      <PageBreadcrumb
        crumbs={[{ label: "ELB" }, { label: "Load balancers", onOpen: openList }, { label: lb }]}
      />
      {instance ? (
        <Found instance={instance} name={lb} tab={tab} onTab={show} onDeleted={openList} />
      ) : (
        <h1 id="lb-title" className="font-heading text-lg font-medium">
          {lb}
        </h1>
      )}
    </section>
  )
}

function Found({
  instance,
  name,
  tab,
  onTab,
  onDeleted,
}: {
  instance: string
  name: string
  tab: LbTab
  onTab: (tab: LbTab) => void
  onDeleted: () => void
}) {
  const lbs = useLoadBalancers(instance)
  const lb = lbs.data?.find((l) => l.name === name)
  const listeners = useListeners(instance, lb?.arn)
  if (lbs.isPending || (lb && listeners.isPending)) return <Skeleton className="h-32" />
  const error = lbs.error ?? listeners.error
  if (error || !lb || !listeners.data) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t open load balancer {name}</AlertTitle>
        <AlertDescription>
          {error ? errorMessage(error) : "There's no load balancer of this name."}
        </AlertDescription>
      </Alert>
    )
  }
  return (
    <LoadBalancerView
      instance={instance}
      lb={lb}
      listeners={listeners.data}
      tab={tab}
      onTab={onTab}
      onDeleted={onDeleted}
    />
  )
}

function LoadBalancerView({
  instance,
  lb,
  listeners,
  tab,
  onTab,
  onDeleted,
}: {
  instance: string
  lb: LoadBalancer
  listeners: Parameters<typeof ListenersTab>[0]["listeners"]
  tab: LbTab
  onTab: (tab: LbTab) => void
  onDeleted: () => void
}) {
  const remove = useDeleteLoadBalancer(instance)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex items-center gap-2">
            <h1 id="lb-title" className="font-heading text-lg font-medium">
              {lb.name}
            </h1>
            <Badge variant={lb.state === "active" ? "secondary" : "outline"}>{lb.state}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {lb.type} · {lb.scheme} · {lb.zones.join(", ")}
            {lb.vpc && ` · ${lb.vpc}`}
          </p>
          <p className="flex items-center gap-1 text-sm">
            Listens on this machine at <span className="font-mono text-xs">{lb.dnsName}</span>
            <CopyButton text={lb.dnsName} what="address" />
          </p>
          <div className="flex min-w-0 items-center gap-1">
            <p className="truncate font-mono text-xs text-muted-foreground">{lb.arn}</p>
            <CopyButton text={lb.arn} what="ARN" />
          </div>
        </div>
        <ConfirmButton
          trigger={<Button variant="destructive" />}
          title={`Delete load balancer ${lb.name}?`}
          description="Its listeners and rules go with it; its target groups stay."
          confirmLabel="Delete"
          agentConfirm={`Permanently deletes load balancer ${lb.name}`}
          done={`Deleted ${lb.name}`}
          failed={`Couldn't delete ${lb.name}`}
          onConfirm={async () => {
            await remove.mutateAsync(lb.arn)
            onDeleted()
          }}
        >
          <Trash2Icon data-icon="inline-start" />
          Delete
        </ConfirmButton>
      </div>
      <Tabs value={tab} onValueChange={(next) => isLbTab(next) && onTab(next)}>
        <TabsList aria-label="Load balancer tabs">
          {lbTabs.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="listeners" className="pt-3">
          <ListenersTab instance={instance} loadBalancer={lb} listeners={listeners} />
        </TabsContent>
        <TabsContent value="tester" className="pt-3">
          <RouteTesterTab instance={instance} listeners={listeners} />
        </TabsContent>
        <TabsContent value="attributes" className="pt-3">
          <Attributes instance={instance} arn={lb.arn} />
        </TabsContent>
        <TabsContent value="tags" className="pt-3">
          <Tags instance={instance} arn={lb.arn} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function Attributes({ instance, arn }: { instance: string; arn: string }) {
  return <Pairs label="Attributes" read={useAttributes(instance, arn)} />
}

function Tags({ instance, arn }: { instance: string; arn: string }) {
  return <Pairs label="Tags" read={useTags(instance, arn)} />
}

/** Keys and values, as a two-column list. */
function Pairs({
  label,
  read,
}: {
  label: string
  read: {
    isPending: boolean
    isError: boolean
    error: unknown
    data?: { key: string; value: string }[]
  }
}) {
  if (read.isPending) return <Skeleton className="h-24" />
  if (read.isError || !read.data)
    return <p className="text-sm text-destructive">{errorMessage(read.error)}</p>
  if (read.data.length === 0) return <p className="text-sm text-muted-foreground">None.</p>
  return (
    <dl aria-label={label} className="grid grid-cols-[minmax(0,20rem)_1fr] gap-x-4 gap-y-1 text-sm">
      {read.data.map((p) => (
        <div key={p.key} className="contents">
          <dt className="font-mono text-xs text-muted-foreground">{p.key}</dt>
          <dd className="font-mono text-xs">{p.value || "—"}</dd>
        </div>
      ))}
    </dl>
  )
}
