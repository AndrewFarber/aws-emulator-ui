import { GlobeIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { useState } from "react"

import {
  useCreateInternetGateway,
  useDeleteInternetGateway,
  useVpcInternetGateways,
} from "@/api/vpc/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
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
import { errorMessage } from "@/lib/format"

/** The internet gateways attached to a VPC, with create and attach, and detach and delete. */
export function InternetGatewaysSection({ instance, vpcId }: { instance: string; vpcId: string }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <CreateInternetGatewayDialog instance={instance} vpcId={vpcId} />
      </div>
      <GatewayTable instance={instance} vpcId={vpcId} />
    </div>
  )
}

function GatewayTable({ instance, vpcId }: { instance: string; vpcId: string }) {
  const gateways = useVpcInternetGateways(instance, vpcId)
  const remove = useDeleteInternetGateway(instance, vpcId)

  if (gateways.isPending) {
    return <Skeleton className="h-16" />
  }
  if (gateways.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list internet gateways</AlertTitle>
        <AlertDescription>{errorMessage(gateways.error)}</AlertDescription>
      </Alert>
    )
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
function CreateInternetGatewayDialog({ instance, vpcId }: { instance: string; vpcId: string }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const create = useCreateInternetGateway(instance, vpcId)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      create.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let gatewayId: string
    try {
      gatewayId = await create.mutateAsync(name.trim())
    } catch {
      return // shown under the form
    }
    toast.success(`Attached internet gateway ${gatewayId}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create and attach internet gateway
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create internet gateway</DialogTitle>
            <DialogDescription>
              It's attached to {vpcId} right away. A VPC takes one internet gateway.
            </DialogDescription>
          </DialogHeader>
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
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? "Creating…" : "Create and attach"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
