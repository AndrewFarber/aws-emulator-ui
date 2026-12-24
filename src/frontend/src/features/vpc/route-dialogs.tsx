import { LinkIcon, PlusIcon } from "lucide-react"
import { useState } from "react"
import type { RegionParams } from "@/api/types"

import type { VpcRouteTable } from "@/api/vpc/client"
import {
  useAssociateRouteTable,
  useCreateRoute,
  useCreateRouteTable,
  useVpcInternetGateways,
  useVpcSubnets,
} from "@/api/vpc/queries"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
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
export function CreateRouteTableDialog({ where, vpcId }: { where: RegionParams; vpcId: string }) {
  const [name, setName] = useState("")
  const create = useCreateRouteTable(where, vpcId)

  const dialog = useFormDialog({ mutation: create, onClose: () => setName("") })

  async function save() {
    const tableId = await create.mutateAsync(name.trim())
    toast.success(`Created route table ${tableId}`)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Create route table
        </>
      }
      title="Create route table"
      description={
        <>In {vpcId}. It starts with the VPC's local route; associate subnets to use it.</>
      }
      mutation={create}
      onSubmit={save}
      submitLabel="Create"
      pendingLabel="Creating…"
    >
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
    </FormDialog>
  )
}

/** Adds a route that sends an IPv4 destination to one of the VPC's internet gateways. */
export function AddRouteDialog({
  where,
  vpcId,
  table,
}: {
  where: RegionParams
  vpcId: string
  table: VpcRouteTable
}) {
  const [destination, setDestination] = useState(everywhere)
  const [gatewayId, setGatewayId] = useState("")
  const gateways = useVpcInternetGateways(where, vpcId)
  const create = useCreateRoute(where)

  const dialog = useFormDialog({
    mutation: create,
    onClose: () => {
      setDestination(everywhere)
      setGatewayId("")
    },
  })

  const typed = destination.trim()
  const problem = cidrProblem(typed, 0, 32)
  const gatewayList = gateways.data ?? []
  // The first gateway is picked until another one is.
  const chosenGateway = gatewayId || gatewayList[0]?.id || ""

  async function save() {
    await create.mutateAsync({
      routeTableId: table.id,
      destination: typed,
      gatewayId: chosenGateway,
    })
    toast.success(`Added route ${typed} to ${table.id}`)
  }

  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <PlusIcon data-icon="inline-start" />
        Add route
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={dialog.submit(save)} className="grid gap-4">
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
  where,
  vpcId,
  table,
}: {
  where: RegionParams
  vpcId: string
  table: VpcRouteTable
}) {
  const [subnetId, setSubnetId] = useState("")
  const subnets = useVpcSubnets(where, vpcId)
  const associate = useAssociateRouteTable(where)

  const dialog = useFormDialog({ mutation: associate, onClose: () => setSubnetId("") })

  const associated = new Set(table.associations.map((a) => a.subnetId))
  const choices = (subnets.data ?? []).filter((s) => !associated.has(s.id))
  // The first subnet is picked until another one is.
  const chosenSubnet = subnetId || choices[0]?.id || ""

  async function save() {
    await associate.mutateAsync({ routeTableId: table.id, subnetId: chosenSubnet })
    toast.success(`Associated ${chosenSubnet} with ${table.id}`)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <LinkIcon data-icon="inline-start" />
          Associate subnet
        </>
      }
      triggerRender={<Button variant="outline" size="sm" />}
      title="Associate subnet"
      description={<>The subnet then uses {table.id} instead of its current route table.</>}
      mutation={associate}
      onSubmit={save}
      submitLabel="Associate"
      pendingLabel="Associating…"
      disabled={!chosenSubnet}
    >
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
    </FormDialog>
  )
}
