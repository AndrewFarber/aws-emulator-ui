import { GlobeIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { useState } from "react"
import type { RegionParams } from "@/api/types"

import {
  useCreateInternetGateway,
  useDeleteInternetGateway,
  useVpcInternetGateways,
} from "@/api/vpc/queries"
import { CallFailed } from "@/components/call-failed"
import { ConfirmButton } from "@/components/confirm-button"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldLabel } from "@/components/ui/field"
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
import { toast } from "@/components/ui/toast"

/** The internet gateways attached to a VPC, with create and attach, and detach and delete. */
export function InternetGatewaysSection({ where, vpcId }: { where: RegionParams; vpcId: string }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <CreateInternetGatewayDialog where={where} vpcId={vpcId} />
      </div>
      <GatewayTable where={where} vpcId={vpcId} />
    </div>
  )
}

function GatewayTable({ where, vpcId }: { where: RegionParams; vpcId: string }) {
  const gateways = useVpcInternetGateways(where, vpcId)
  const remove = useDeleteInternetGateway(where, vpcId)

  if (gateways.isPending) {
    return <Skeleton className="h-16" />
  }
  if (gateways.isError) {
    return <CallFailed error={gateways.error}>Couldn't list internet gateways</CallFailed>
  }
  if (gateways.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <GlobeIcon />
          </EmptyMedia>
          <EmptyTitle>No internet gateway attached</EmptyTitle>
          <EmptyDescription>
            Attach one, then add a route to it, for subnets that reach the internet.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table aria-label="Internet gateways">
      <TableHeader>
        <TableRow>
          <TableHead>Internet gateway ID</TableHead>
          <TableHead>Name</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {gateways.data.map((g) => {
          const what = `internet gateway ${g.id}`
          return (
            <TableRow key={g.id}>
              <TableCell className="font-mono text-xs">{g.id}</TableCell>
              <TableCell>{g.name || "—"}</TableCell>
              <TableCell>
                <ConfirmButton
                  trigger={<Button variant="ghost" size="icon-sm" aria-label={`Delete ${what}`} />}
                  title={`Detach and delete ${what}?`}
                  description="It's detached from this VPC, then deleted. Routes to it become blackholes. This can't be undone."
                  confirmLabel="Detach and delete"
                  agentConfirm={`Detaches and permanently deletes ${what}`}
                  done={`Deleted ${what}`}
                  failed={`Couldn't delete ${what}`}
                  onConfirm={() => remove.mutateAsync(g.id)}
                >
                  <Trash2Icon />
                </ConfirmButton>
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

/** Creates an internet gateway, with an optional name, and attaches it to the VPC. */
function CreateInternetGatewayDialog({ where, vpcId }: { where: RegionParams; vpcId: string }) {
  const [name, setName] = useState("")
  const create = useCreateInternetGateway(where, vpcId)

  const dialog = useFormDialog({ mutation: create, onClose: () => setName("") })

  async function save() {
    const gatewayId = await create.mutateAsync(name.trim())
    toast.success(`Attached internet gateway ${gatewayId}`)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Create and attach internet gateway
        </>
      }
      title="Create internet gateway"
      description={<>It's attached to {vpcId} right away. A VPC takes one internet gateway.</>}
      mutation={create}
      onSubmit={save}
      submitLabel="Create and attach"
      pendingLabel="Creating…"
    >
      <Field>
        <FieldLabel htmlFor="gateway-name">Name (optional)</FieldLabel>
        <Input
          id="gateway-name"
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
