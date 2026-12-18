import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { useCreateVpc } from "@/api/vpc/queries"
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
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { cidrProblem } from "./cidr"

/** The CIDR block a new VPC starts with. */
const defaultCidr = "10.0.0.0/16"

/** Creates a VPC from an IPv4 CIDR block, with an optional name and DNS hostnames. */
export function CreateVpcDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (vpcId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [cidr, setCidr] = useState(defaultCidr)
  const [name, setName] = useState("")
  const [dnsHostnames, setDnsHostnames] = useState(false)
  const create = useCreateVpc(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setCidr(defaultCidr)
      setName("")
      setDnsHostnames(false)
      create.reset()
    }
  }

  // EC2 takes VPC blocks from /16 to /28.
  const problem = cidrProblem(cidr.trim(), 16, 28)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let vpcId: string
    try {
      vpcId = await create.mutateAsync({ cidr: cidr.trim(), name: name.trim(), dnsHostnames })
    } catch {
      return // shown under the form
    }
    toast.success(`Created VPC ${vpcId}`)
    onOpenChange(false)
    onCreated(vpcId)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create VPC
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create VPC</DialogTitle>
            <DialogDescription>
              In {instance} only; nothing reaches real AWS. It comes with a main route table, a
              default security group and a network ACL.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="vpc-name">Name (optional)</FieldLabel>
            <Input
              id="vpc-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              value={name}
              onValueChange={(next) => setName(next)}
            />
          </Field>
          <Field data-invalid={problem ? true : undefined}>
            <FieldLabel htmlFor="vpc-cidr">IPv4 CIDR block</FieldLabel>
            <Input
              id="vpc-cidr"
              autoComplete="off"
              spellCheck={false}
              required
              aria-invalid={problem ? true : undefined}
              className="font-mono"
              value={cidr}
              onValueChange={(next) => setCidr(next)}
            />
            {problem ? (
              <FieldError>{problem}</FieldError>
            ) : (
              <FieldDescription>From /16 (65,536 addresses) to /28 (16).</FieldDescription>
            )}
          </Field>
          <div className="flex items-center gap-3 text-sm">
            <Switch
              aria-label="Enable DNS hostnames"
              checked={dnsHostnames}
              onCheckedChange={setDnsHostnames}
            />
            <span>Enable DNS hostnames (public DNS names for addresses in this VPC)</span>
          </div>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={problem !== undefined || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
