import { ArrowDownIcon, ArrowUpIcon } from "lucide-react"

import type { Listener, LoadBalancer, TargetGroup } from "@/api/elb/map"
import { listenerUrl } from "@/api/elb/map"
import { useDeleteRule, useRules, useSwapPriorities, useTargetGroups } from "@/api/elb/queries"
import { conditionLabel, inPriorityOrder } from "@/api/elb/routing"
import { ConfirmDelete } from "@/components/confirm-delete"
import { CopyButton } from "@/components/copy-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { ActionLabel } from "./action-label"

/** Each listener with its rules in priority order: conditions in words, and what each does. */
export function ListenersTab({
  instance,
  loadBalancer,
  listeners,
}: {
  instance: string
  loadBalancer: LoadBalancer
  listeners: Listener[]
}) {
  const groups = useTargetGroups(instance)
  if (listeners.length === 0) {
    return <p className="text-sm text-muted-foreground">No listeners: it takes no requests.</p>
  }
  return (
    <div className="flex flex-col gap-6">
      {listeners.map((l) => (
        <ListenerRules
          key={l.arn}
          instance={instance}
          loadBalancer={loadBalancer}
          listener={l}
          groups={groups.data ?? []}
        />
      ))}
    </div>
  )
}

function ListenerRules({
  instance,
  loadBalancer,
  listener,
  groups,
}: {
  instance: string
  loadBalancer: LoadBalancer
  listener: Listener
  groups: TargetGroup[]
}) {
  const rules = useRules(instance, listener.arn)
  const swap = useSwapPriorities(instance, listener.arn)
  const remove = useDeleteRule(instance, listener.arn)
  const url = listenerUrl(loadBalancer.dnsName, listener)
  const curl = `curl -i ${url}/`
  return (
    <section
      aria-label={`Listener ${listener.protocol} ${listener.port}`}
      className="flex flex-col gap-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-medium">
          {listener.protocol} :{listener.port}
        </h2>
        <span className="flex items-center gap-1 font-mono text-xs text-muted-foreground">
          {curl}
          <CopyButton text={curl} what="the curl command" />
        </span>
      </div>
      {rules.isPending && <Skeleton className="h-20" />}
      {rules.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t read the rules</AlertTitle>
          <AlertDescription>{errorMessage(rules.error)}</AlertDescription>
        </Alert>
      )}
      {rules.data && (
        <Table aria-label={`Rules of ${listener.protocol} ${listener.port}`}>
          <TableHeader>
            <TableRow>
              <TableHead className="w-20">Priority</TableHead>
              <TableHead>When</TableHead>
              <TableHead>Then</TableHead>
              <TableHead className="w-28">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(() => {
              const ordered = inPriorityOrder(rules.data)
              const numbered = ordered.filter((r) => !r.isDefault)
              return ordered.map((r) => {
                const i = numbered.indexOf(r)
                return (
                  <TableRow key={r.arn}>
                    <TableCell className="tabular-nums">{r.priority}</TableCell>
                    <TableCell className="text-sm">
                      {r.isDefault ? (
                        <span className="text-muted-foreground">anything else</span>
                      ) : (
                        r.conditions.map(conditionLabel).join(" and ")
                      )}
                    </TableCell>
                    <TableCell className="text-sm">
                      <ActionLabel instance={instance} action={r.action} groups={groups} />
                    </TableCell>
                    <TableCell>
                      {!r.isDefault && (
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Move rule ${r.priority} up`}
                            disabled={i === 0 || swap.isPending}
                            onClick={() => swap.mutate({ a: r, b: numbered[i - 1] })}
                          >
                            <ArrowUpIcon />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Move rule ${r.priority} down`}
                            disabled={i === numbered.length - 1 || swap.isPending}
                            onClick={() => swap.mutate({ a: r, b: numbered[i + 1] })}
                          >
                            <ArrowDownIcon />
                          </Button>
                          <ConfirmDelete
                            what={`rule ${r.priority}`}
                            description="Requests it matched fall through to the rules after it."
                            onConfirm={() => remove.mutateAsync(r.arn)}
                          />
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })
            })()}
          </TableBody>
        </Table>
      )}
      {swap.isError && <p className="text-sm text-destructive">{errorMessage(swap.error)}</p>}
    </section>
  )
}
