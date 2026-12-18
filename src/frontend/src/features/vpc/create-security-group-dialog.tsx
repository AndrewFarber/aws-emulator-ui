import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { useCreateSecurityGroup, useVpcs } from "@/api/vpc/queries"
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

/** Creates a security group in a VPC; vpcId preselects one, such as the list's filter. */
export function CreateSecurityGroupDialog({
  instance,
  vpcId,
  onCreated,
}: {
  instance: string
  vpcId?: string
  onCreated: (groupId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [chosenVpc, setChosenVpc] = useState("")
  const vpcs = useVpcs(instance)
  const create = useCreateSecurityGroup(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setDescription("")
      setChosenVpc("")
      create.reset()
    }
  }

  const vpcList = vpcs.data ?? []
  // Until one is picked: the preselected VPC, else the default VPC, else the first.
  const defaultVpc = vpcList.find((v) => v.isDefault) ?? vpcList[0]
  const vpc = chosenVpc || vpcId || defaultVpc?.id || ""

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let groupId: string
    try {
      groupId = await create.mutateAsync({
        name: name.trim(),
        // EC2 requires a description.
        description: description.trim() || name.trim(),
        vpcId: vpc,
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Created security group ${name.trim()}`)
    onOpenChange(false)
    onCreated(groupId)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create security group
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create security group</DialogTitle>
            <DialogDescription>
              It starts with no inbound rules and one outbound rule that allows all traffic.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="group-name">Name</FieldLabel>
            <Input
              id="group-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(next) => setName(next)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="group-description">Description</FieldLabel>
            <Input
              id="group-description"
              autoComplete="off"
              value={description}
              onValueChange={(next) => setDescription(next)}
            />
            <FieldDescription>Left empty, the name is used.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel>VPC</FieldLabel>
            <Select
              items={vpcList.map((v) => ({ value: v.id, label: v.name || v.id }))}
              value={vpc}
              onValueChange={(next) => setChosenVpc((next as string) ?? "")}
            >
              <SelectTrigger aria-label="VPC" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {vpcList.map((v) => (
                  <SelectItem key={v.id} value={v.id} label={v.name || v.id}>
                    {v.name ? `${v.name} (${v.id})` : v.id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {vpcs.isError && <FieldError>{errorMessage(vpcs.error)}</FieldError>}
          </Field>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!name.trim() || !vpc || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
