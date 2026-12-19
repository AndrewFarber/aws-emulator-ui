import { NetworkIcon } from "lucide-react"
import { useState } from "react"

import type { WafIpSet, WafScope } from "@/api/waf/client"
import { useDeleteWafIpSet, useSetWafIpSetAddresses, useWafIpSets } from "@/api/waf/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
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
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { wafErrorMessage } from "./errors"
import { CreateIpSetDialog, EditIpSetDialog } from "./ip-set-dialogs"
import { ScopeSelect, scopeLabel } from "./scope-select"

/** How many of an IP set's addresses the table shows before "and n more". */
const shownAddresses = 3

/** WAF: the IP sets in one scope, with create, edit addresses and delete. */
export function IpSetsPage() {
  const instance = useHealthyInstance()
  const [scope, setScope] = useState<WafScope>("REGIONAL")

  return (
    <section className="flex flex-col gap-4" aria-labelledby="ipsets-title">
      <PageBreadcrumb crumbs={[{ label: "WAF" }]} />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 id="ipsets-title" className="font-heading text-lg font-medium">
          IP sets
        </h1>
        <div className="flex items-center gap-2">
          <ScopeSelect value={scope} onChange={setScope} />
          {instance && <CreateIpSetDialog instance={instance} scope={scope} />}
        </div>
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <IpSetTable instance={instance} scope={scope} />}
    </section>
  )
}

function IpSetTable({ instance, scope }: { instance: string; scope: WafScope }) {
  const ipSets = useWafIpSets(instance, scope)

  if (ipSets.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (ipSets.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list IP sets</AlertTitle>
        <AlertDescription>{errorMessage(ipSets.error)}</AlertDescription>
      </Alert>
    )
  }
  if (ipSets.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <NetworkIcon />
          </EmptyMedia>
          <EmptyTitle>No {scopeLabel(scope)} IP sets yet</EmptyTitle>
          <EmptyDescription>
            Create one here, then match it in a web ACL rule to allow or block its addresses.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table aria-label="IP sets">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Version</TableHead>
          <TableHead>Addresses</TableHead>
          <TableHead>Description</TableHead>
          <TableHead className="w-20">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {ipSets.data.map((ipSet) => (
          <IpSetRow key={ipSet.id} instance={instance} ipSet={ipSet} />
        ))}
      </TableBody>
    </Table>
  )
}

function IpSetRow({ instance, ipSet }: { instance: string; ipSet: WafIpSet }) {
  const remove = useDeleteWafIpSet(instance)
  const setAddresses = useSetWafIpSetAddresses(instance)
  const shown = ipSet.addresses.slice(0, shownAddresses)
  const more = ipSet.addresses.length - shown.length
  // The address requests from this machine come from, as WAF sees them on the instance.
  const local = ipSet.version === "IPV4" ? "127.0.0.1/32" : "::1/128"

  /** Saves the set with one address more or less; WAF takes the whole list. */
  async function change(addresses: string[], done: string) {
    try {
      await setAddresses.mutateAsync({ ipSet, addresses })
    } catch (err) {
      toast.error(`Couldn't change IP set ${ipSet.name}`, { description: wafErrorMessage(err) })
      return
    }
    toast.success(done)
  }

  /** Deletes the IP set; a lost lock is put in words the toast can show. */
  async function deleteIpSet() {
    try {
      await remove.mutateAsync(ipSet)
    } catch (err) {
      throw new Error(wafErrorMessage(err))
    }
  }

  return (
    <TableRow>
      <TableCell>
        {ipSet.name}
        <span className="block font-mono text-xs text-muted-foreground">{ipSet.id}</span>
      </TableCell>
      <TableCell>{ipSet.version === "IPV4" ? "IPv4" : "IPv6"}</TableCell>
      <TableCell className="font-mono text-xs">
        {shown.length === 0 && "—"}
        {shown.map((address) => (
          <span key={address} className="flex items-center gap-1">
            {address}
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove ${address} from ${ipSet.name}`}
              disabled={setAddresses.isPending}
              onClick={() =>
                void change(
                  ipSet.addresses.filter((a) => a !== address),
                  `Removed ${address} from ${ipSet.name}`,
                )
              }
            >
              ×
            </Button>
          </span>
        ))}
        {more > 0 && <span className="block font-sans text-muted-foreground">and {more} more</span>}
        {!ipSet.addresses.includes(local) && (
          <Button
            variant="link"
            className="h-auto px-0 font-sans text-xs"
            disabled={setAddresses.isPending}
            onClick={() =>
              void change([...ipSet.addresses, local], `Added ${local} to ${ipSet.name}`)
            }
          >
            Add this machine ({local})
          </Button>
        )}
      </TableCell>
      <TableCell className="max-w-64 truncate text-muted-foreground">
        {ipSet.description || "—"}
      </TableCell>
      <TableCell>
        <span className="flex items-center gap-1">
          <EditIpSetDialog instance={instance} ipSet={ipSet} />
          <ConfirmDelete
            what={`IP set ${ipSet.name}`}
            description="This can't be undone. WAF won't delete an IP set a web ACL rule still uses."
            onConfirm={deleteIpSet}
          />
        </span>
      </TableCell>
    </TableRow>
  )
}
