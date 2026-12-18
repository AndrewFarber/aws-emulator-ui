import { PlusIcon } from "lucide-react"
import { useState } from "react"

import type { Vpc } from "@/api/vpc/client"
import { useAvailabilityZones, useCreateSubnet } from "@/api/vpc/queries"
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
import { cidrProblem, isCidrInside } from "./cidr"

/** The zone choice that lets EC2 pick one. */
const anyZone = "any"

/** Why a subnet's block won't do in this VPC, or undefined when it will. */
function subnetCidrProblem(cidr: string, vpc: Vpc): string | undefined {
  // EC2 takes subnet blocks from /16 to /28.
  const problem = cidrProblem(cidr, 16, 28)
  if (problem) return problem
  const inside = vpc.cidrs.some((block) => isCidrInside(cidr, block))
  if (!inside) return `${cidr} isn't inside the VPC's ${vpc.cidrs.join(", ")}.`
  return undefined
}

/** Creates a subnet in a VPC, with a block inside the VPC's and an availability zone. */
export function CreateSubnetDialog({ instance, vpc }: { instance: string; vpc: Vpc }) {
  const [open, setOpen] = useState(false)
  const [cidr, setCidr] = useState("")
  const [zone, setZone] = useState(anyZone)
  const [name, setName] = useState("")
  const zones = useAvailabilityZones(instance)
  const create = useCreateSubnet(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setCidr("")
      setZone(anyZone)
      setName("")
      create.reset()
    }
  }

  // On the root, so the trigger shows the label before the list first opens.
  const zoneNames = (zones.data ?? []).map((z) => ({ value: z, label: z }))
  const zoneItems = [{ value: anyZone, label: "Any (EC2 picks)" }, ...zoneNames]
  const typed = cidr.trim()
  const problem = typed ? subnetCidrProblem(typed, vpc) : undefined

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let subnetId: string
    try {
      subnetId = await create.mutateAsync({
        vpcId: vpc.id,
        cidr: typed,
        availabilityZone: zone === anyZone ? "" : zone,
        name: name.trim(),
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Created subnet ${subnetId}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create subnet
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create subnet</DialogTitle>
            <DialogDescription>
              In {vpc.id}, which has {vpc.cidrs.join(", ")}.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="subnet-name">Name (optional)</FieldLabel>
            <Input
              id="subnet-name"
              autoComplete="off"
              spellCheck={false}
              value={name}
              onValueChange={(next) => setName(next)}
            />
          </Field>
          <Field data-invalid={problem ? true : undefined}>
            <FieldLabel htmlFor="subnet-cidr">IPv4 CIDR block</FieldLabel>
            <Input
              id="subnet-cidr"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              aria-invalid={problem ? true : undefined}
              className="font-mono"
              placeholder={vpc.cidr.replace(/\/\d+$/, "/24")}
              value={cidr}
              onValueChange={(next) => setCidr(next)}
            />
            {problem ? (
              <FieldError>{problem}</FieldError>
            ) : (
              <FieldDescription>Inside the VPC's block, from /16 to /28.</FieldDescription>
            )}
          </Field>
          <Field>
            <FieldLabel>Availability zone</FieldLabel>
            <Select
              items={zoneItems}
              value={zone}
              onValueChange={(next) => setZone((next as string) ?? anyZone)}
            >
              <SelectTrigger aria-label="Availability zone" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={anyZone} label="Any (EC2 picks)">
                  Any (EC2 picks)
                </SelectItem>
                {(zones.data ?? []).map((z) => (
                  <SelectItem key={z} value={z} label={z}>
                    {z}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {zones.isError && <FieldError>{errorMessage(zones.error)}</FieldError>}
          </Field>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!typed || problem !== undefined || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
