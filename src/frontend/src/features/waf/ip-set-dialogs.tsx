import { PencilIcon, PlusIcon } from "lucide-react"
import { useState } from "react"
import type { RegionParams } from "@/api/types"
import { scopeWhere, type WafIpSet, type WafIpVersion, type WafScope } from "@/api/waf/client"
import { useCreateWafIpSet, useSetWafIpSetAddresses } from "@/api/waf/queries"
import { useFormDialog } from "@/components/form-dialog"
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
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { whereText } from "@/lib/region-choice"
import { addressProblems, parseAddresses } from "./cidr"
import { wafErrorMessage } from "./errors"
import { wafNamePattern } from "./rules"
import { ScopeSelect } from "./scope-select"

/** The IP versions an IP set can hold, with their names. */
const ipVersions: { value: WafIpVersion; label: string }[] = [
  { value: "IPV4", label: "IPv4" },
  { value: "IPV6", label: "IPv6" },
]

/** The addresses field: CIDR blocks one per line, with what's wrong with them underneath. */
function AddressesField({
  value,
  onChange,
  version,
}: {
  value: string
  onChange: (value: string) => void
  version: WafIpVersion
}) {
  const problems = addressProblems(parseAddresses(value), version)
  const placeholder = version === "IPV4" ? "192.0.2.0/24\n198.51.100.7/32" : "2001:db8::/32"
  return (
    <Field data-invalid={problems.length > 0 ? true : undefined}>
      <FieldLabel htmlFor="waf-ipset-addresses">Addresses</FieldLabel>
      <Textarea
        id="waf-ipset-addresses"
        spellCheck={false}
        className="max-h-80 min-h-32 font-mono text-xs"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={problems.length > 0 ? true : undefined}
      />
      <FieldDescription>
        CIDR blocks, one per line. A single address is {version === "IPV4" ? "/32" : "/128"}.
      </FieldDescription>
      {problems.length > 0 && <FieldError>{problems.join(" ")}</FieldError>}
    </Field>
  )
}

/** Creates an IP set in a scope, with its addresses. */
export function CreateIpSetDialog({
  where,
  scope: initialScope,
}: {
  where: RegionParams
  /** The scope the list shows, which a new IP set starts in. */
  scope: WafScope
}) {
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [scope, setScope] = useState<WafScope>(initialScope)
  const [version, setVersion] = useState<WafIpVersion>("IPV4")
  const [addresses, setAddresses] = useState("")
  const create = useCreateWafIpSet(where)

  const dialog = useFormDialog({
    mutation: create,
    onOpen: () => {
      setName("")
      setDescription("")
      setScope(initialScope)
      setVersion("IPV4")
      setAddresses("")
    },
  })

  const trimmed = name.trim()
  const parsed = parseAddresses(addresses)
  const valid = wafNamePattern.test(trimmed) && addressProblems(parsed, version).length === 0

  async function save() {
    await create.mutateAsync({
      scope,
      name: trimmed,
      description: description.trim(),
      version,
      addresses: parsed,
    })
    toast.success(`Created IP set ${trimmed}`)
  }

  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create IP set
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={dialog.submit(save)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create IP set</DialogTitle>
            <DialogDescription>
              A list of addresses a web ACL rule can match. In {whereText(scopeWhere(where, scope))}{" "}
              only; nothing reaches real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="waf-ipset-name">Name</FieldLabel>
            <Input
              id="waf-ipset-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              placeholder="blocked-addresses"
              value={name}
              onValueChange={(next) => setName(next)}
            />
            <FieldDescription>Letters, digits, hyphens and underscores.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="waf-ipset-description">Description (optional)</FieldLabel>
            <Input
              id="waf-ipset-description"
              autoComplete="off"
              value={description}
              onValueChange={(next) => setDescription(next)}
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field>
              <FieldLabel>Scope</FieldLabel>
              <ScopeSelect value={scope} onChange={setScope} className="w-full" />
            </Field>
            <Field>
              <FieldLabel>IP version</FieldLabel>
              <Select
                value={version}
                onValueChange={(next) => setVersion((next as WafIpVersion | null) ?? "IPV4")}
              >
                <SelectTrigger aria-label="IP version" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ipVersions.map((v) => (
                    <SelectItem key={v.value} value={v.value} label={v.label}>
                      {v.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <AddressesField value={addresses} onChange={setAddresses} version={version} />
          {create.isError && <FieldError>{wafErrorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!valid || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Replaces an IP set's addresses; the save reads the IP set afresh for its lock token. */
export function EditIpSetDialog({ where, ipSet }: { where: RegionParams; ipSet: WafIpSet }) {
  const [addresses, setAddresses] = useState("")
  const save = useSetWafIpSetAddresses(where)

  // Each opening starts from the addresses as listed, which an earlier save may have changed.
  const dialog = useFormDialog({
    mutation: save,
    onOpen: () => setAddresses(ipSet.addresses.join("\n")),
  })

  const parsed = parseAddresses(addresses)
  const valid = addressProblems(parsed, ipSet.version).length === 0

  async function saveForm() {
    await save.mutateAsync({ ipSet, addresses: parsed })
    toast.success(`Saved the addresses of IP set ${ipSet.name}`)
  }

  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Edit addresses of IP set ${ipSet.name}`}
          />
        }
      >
        <PencilIcon />
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={dialog.submit(saveForm)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Edit addresses of {ipSet.name}</DialogTitle>
            <DialogDescription>
              Replaces every address in the set. Rules that use it match the new ones right away.
            </DialogDescription>
          </DialogHeader>
          <AddressesField value={addresses} onChange={setAddresses} version={ipSet.version} />
          {save.isError && <FieldError>{wafErrorMessage(save.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!valid || save.isPending}>
              {save.isPending ? "Saving…" : "Save addresses"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
