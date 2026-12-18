import { LinkIcon, PlusIcon } from "lucide-react"
import { useState } from "react"

import type { VpcRouteTable } from "@/api/vpc/client"
import {
  useAssociateRouteTable,
  useCreateRoute,
  useCreateRouteTable,
  useVpcInternetGateways,
  useVpcSubnets,
} from "@/api/vpc/queries"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { cidrProblem } from "./cidr"

/** The destination a new route starts with: everywhere. */
const everywhere = "0.0.0.0/0"

/** Creates a route table in a VPC, with an optional name. */
export function CreateRouteTableDialog({ instance, vpcId }: { instance: string; vpcId: string }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const create = useCreateRouteTable(instance, vpcId)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      create.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let tableId: string
    try {
      tableId = await create.mutateAsync(name.trim())
    } catch {
      return // shown under the form
    }
    toast.success(`Created route table ${tableId}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create route table
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create route table</DialogTitle>
            <DialogDescription>
              In {vpcId}. It starts with the VPC's local route; associate subnets to use it.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="route-table-name">Name (optional)</FieldLabel>
            <Input
              id="route-table-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              value={name}
              onValueChange={(next) => setName(next)}
            />
          </Field>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Adds a route that sends an IPv4 destination to one of the VPC's internet gateways. */
export function AddRouteDialog({
  instance,
  vpcId,
  table,
}: {
  instance: string
  vpcId: string
  table: VpcRouteTable
}) {
  const [open, setOpen] = useState(false)
  const [destination, setDestination] = useState(everywhere)
  const [gatewayId, setGatewayId] = useState("")
  const gateways = useVpcInternetGateways(instance, vpcId)
  const create = useCreateRoute(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setDestination(everywhere)
      setGatewayId("")
      create.reset()
    }
  }

  const typed = destination.trim()
  const problem = cidrProblem(typed, 0, 32)
  const gatewayList = gateways.data ?? []
  // The first gateway is picked until another one is.
  const chosenGateway = gatewayId || gatewayList[0]?.id || ""

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await create.mutateAsync({
        routeTableId: table.id,
        destination: typed,
        gatewayId: chosenGateway,
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Added route ${typed} to ${table.id}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <PlusIcon data-icon="inline-start" />
        Add route
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Add route</DialogTitle>
            <DialogDescription>
              In {table.id}: traffic for the destination goes to an internet gateway.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={problem ? true : undefined}>
            <FieldLabel htmlFor="route-destination">Destination</FieldLabel>
            <Input
              id="route-destination"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              aria-invalid={problem ? true : undefined}
              className="font-mono"
              value={destination}
              onValueChange={(next) => setDestination(next)}
            />
            {problem ? (
              <FieldError>{problem}</FieldError>
            ) : (
              <FieldDescription>An IPv4 CIDR block; {everywhere} is everywhere.</FieldDescription>
            )}
          </Field>
          <Field>
            <FieldLabel>Next hop</FieldLabel>
            {gatewayList.length > 0 ? (
              <Select
                value={chosenGateway}
                onValueChange={(next) => setGatewayId((next as string) ?? "")}
              >
                <SelectTrigger aria-label="Next hop" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {gatewayList.map((g) => (
                    <SelectItem key={g.id} value={g.id} label={g.id}>
                      {g.name ? `${g.id} (${g.name})` : g.id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <FieldDescription>
                {gateways.isPending
                  ? "Loading internet gateways…"
                  : "This VPC has no internet gateway. Create one on the Internet gateways tab first."}
              </FieldDescription>
            )}
          </Field>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button
              type="submit"
              disabled={problem !== undefined || !chosenGateway || create.isPending}
            >
              {create.isPending ? "Adding…" : "Add route"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Associates one of the VPC's subnets with a route table. */
export function AssociateSubnetDialog({
  instance,
  vpcId,
  table,
}: {
  instance: string
  vpcId: string
  table: VpcRouteTable
}) {
  const [open, setOpen] = useState(false)
  const [subnetId, setSubnetId] = useState("")
  const subnets = useVpcSubnets(instance, vpcId)
  const associate = useAssociateRouteTable(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setSubnetId("")
      associate.reset()
    }
  }

  const associated = new Set(table.associations.map((a) => a.subnetId))
  const choices = (subnets.data ?? []).filter((s) => !associated.has(s.id))
  // The first subnet is picked until another one is.
  const chosenSubnet = subnetId || choices[0]?.id || ""

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await associate.mutateAsync({ routeTableId: table.id, subnetId: chosenSubnet })
    } catch {
      return // shown under the form
    }
    toast.success(`Associated ${chosenSubnet} with ${table.id}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <LinkIcon data-icon="inline-start" />
        Associate subnet
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Associate subnet</DialogTitle>
            <DialogDescription>
              The subnet then uses {table.id} instead of its current route table.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel>Subnet</FieldLabel>
            {choices.length > 0 ? (
              <Select
                value={chosenSubnet}
                onValueChange={(next) => setSubnetId((next as string) ?? "")}
              >
                <SelectTrigger aria-label="Subnet" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {choices.map((s) => (
                    <SelectItem key={s.id} value={s.id} label={s.id}>
                      {s.id} ({s.cidr}
                      {s.name ? `, ${s.name}` : ""})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <FieldDescription>
                {subnets.isPending
                  ? "Loading subnets…"
                  : "Every subnet of this VPC is already associated with this table, or it has none."}
              </FieldDescription>
            )}
          </Field>
          {associate.isError && <FieldError>{errorMessage(associate.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!chosenSubnet || associate.isPending}>
              {associate.isPending ? "Associating…" : "Associate"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
