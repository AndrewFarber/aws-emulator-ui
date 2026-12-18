import { PlusIcon } from "lucide-react"
import { useState } from "react"

import type { WafDefaultAction, WafScope } from "@/api/waf/client"
import { useCreateWafWebAcl } from "@/api/waf/queries"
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
import { wafErrorMessage } from "./errors"
import { wafNamePattern } from "./rules"
import { ScopeSelect } from "./scope-select"

/** The default actions a web ACL can take, with what each means. */
const defaultActions: { value: WafDefaultAction; label: string }[] = [
  { value: "Allow", label: "Allow requests no rule blocks" },
  { value: "Block", label: "Block requests no rule allows" },
]

/**
 * Creates a web ACL with no rules. Its metrics and sampled requests are on,
 * under its own name, so the web ACL page can show what it decided.
 */
export function CreateWebAclDialog({
  instance,
  scope: initialScope,
  onCreated,
}: {
  instance: string
  /** The scope the list shows, which a new web ACL starts in. */
  scope: WafScope
  onCreated: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [scope, setScope] = useState<WafScope>(initialScope)
  const [defaultAction, setDefaultAction] = useState<WafDefaultAction>("Allow")
  const create = useCreateWafWebAcl(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setName("")
      setDescription("")
      setScope(initialScope)
      setDefaultAction("Allow")
      create.reset()
    }
  }

  const trimmed = name.trim()
  const nameValid = wafNamePattern.test(trimmed)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let id: string
    try {
      id = await create.mutateAsync({
        scope,
        name: trimmed,
        description: description.trim(),
        defaultAction,
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Created web ACL ${trimmed}`)
    setOpen(false)
    onCreated(id)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create web ACL
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create web ACL</DialogTitle>
            <DialogDescription>
              In {instance} only; nothing reaches real AWS. It starts with no rules, so its default
              action decides every request until you add some.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={trimmed !== "" && !nameValid ? true : undefined}>
            <FieldLabel htmlFor="waf-acl-name">Name</FieldLabel>
            <Input
              id="waf-acl-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              placeholder="my-web-acl"
              value={name}
              onValueChange={(next) => setName(next)}
            />
            <FieldDescription>Letters, digits, hyphens and underscores.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="waf-acl-description">Description (optional)</FieldLabel>
            <Input
              id="waf-acl-description"
              autoComplete="off"
              value={description}
              onValueChange={(next) => setDescription(next)}
            />
          </Field>
          <Field>
            <FieldLabel>Scope</FieldLabel>
            <ScopeSelect value={scope} onChange={setScope} className="w-full" />
            <FieldDescription>
              Regional web ACLs go in front of API Gateway stages, Cognito user pools and other
              regional resources; CloudFront ones in front of distributions.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel>Default action</FieldLabel>
            <Select
              value={defaultAction}
              onValueChange={(next) =>
                setDefaultAction((next as WafDefaultAction | null) ?? "Allow")
              }
            >
              <SelectTrigger aria-label="Default action" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {defaultActions.map((a) => (
                  <SelectItem key={a.value} value={a.value} label={a.value}>
                    {a.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {create.isError && <FieldError>{wafErrorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!nameValid || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
