import { PlusIcon } from "lucide-react"
import { useState } from "react"
import type { RegionParams } from "@/api/types"
import { useCreateVpc } from "@/api/vpc/queries"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { whereText } from "@/lib/region-choice"
import { cidrProblem } from "./cidr"

/** The CIDR block a new VPC starts with. */
const defaultCidr = "10.0.0.0/16"

/** Creates a VPC from an IPv4 CIDR block, with an optional name and DNS hostnames. */
export function CreateVpcDialog({
  where,
  onCreated,
}: {
  where: RegionParams
  onCreated: (vpcId: string) => void
}) {
  const [cidr, setCidr] = useState(defaultCidr)
  const [name, setName] = useState("")
  const [dnsHostnames, setDnsHostnames] = useState(false)
  const create = useCreateVpc(where)

  const dialog = useFormDialog({
    mutation: create,
    onClose: () => {
      setCidr(defaultCidr)
      setName("")
      setDnsHostnames(false)
    },
  })

  // EC2 takes VPC blocks from /16 to /28.
  const problem = cidrProblem(cidr.trim(), 16, 28)

  async function save() {
    const vpcId = await create.mutateAsync({ cidr: cidr.trim(), name: name.trim(), dnsHostnames })
    toast.success(`Created VPC ${vpcId}`)
    onCreated(vpcId)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Create VPC
        </>
      }
      title="Create VPC"
      description={
        <>
          In {whereText(where)} only; nothing reaches real AWS. It comes with a main route table, a
          default security group and a network ACL.
        </>
      }
      mutation={create}
      onSubmit={save}
      submitLabel="Create"
      pendingLabel="Creating…"
      disabled={problem !== undefined}
    >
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
    </FormDialog>
  )
}
