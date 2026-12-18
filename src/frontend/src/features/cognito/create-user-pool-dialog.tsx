import { PlusIcon } from "lucide-react"
import { useState } from "react"

import type { PasswordPolicy, SignInWith } from "@/api/cognito/client"
import { useCreateUserPool } from "@/api/cognito/queries"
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
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** The ways to sign in, as the select shows them. */
const signInOptions: { value: SignInWith; label: string }[] = [
  { value: "username", label: "Username" },
  { value: "email", label: "Email address as username" },
]

/** The password requirements a switch turns on or off. */
const requirements: { key: keyof Omit<PasswordPolicy, "minimumLength">; label: string }[] = [
  { key: "requireUppercase", label: "Require an uppercase letter" },
  { key: "requireLowercase", label: "Require a lowercase letter" },
  { key: "requireNumbers", label: "Require a number" },
  { key: "requireSymbols", label: "Require a symbol" },
]

/** AWS's default password policy. */
const defaultPolicy: PasswordPolicy = {
  minimumLength: 8,
  requireUppercase: true,
  requireLowercase: true,
  requireNumbers: true,
  requireSymbols: true,
}

/** The shortest and longest minimum length Cognito accepts. */
const shortestMinimum = 6
const longestMinimum = 99

/** Creates a user pool, then hands its ID to onCreated. */
export function CreateUserPoolDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (pool: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [signInWith, setSignInWith] = useState<SignInWith>("username")
  const [policy, setPolicy] = useState(defaultPolicy)
  const create = useCreateUserPool(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setSignInWith("username")
      setPolicy(defaultPolicy)
      create.reset()
    }
  }

  const lengthValid =
    Number.isInteger(policy.minimumLength) &&
    policy.minimumLength >= shortestMinimum &&
    policy.minimumLength <= longestMinimum

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let pool: string
    try {
      pool = await create.mutateAsync({ name: name.trim(), signInWith, passwordPolicy: policy })
    } catch {
      return // shown under the form
    }
    toast.success(`Created user pool "${name.trim()}"`)
    onOpenChange(false)
    onCreated(pool)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create user pool
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create user pool</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="user-pool-name">Pool name</FieldLabel>
            <Input
              id="user-pool-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
            />
          </Field>
          <Field>
            <FieldLabel>Sign in with</FieldLabel>
            <Select
              value={signInWith}
              onValueChange={(next) => setSignInWith((next as SignInWith | null) ?? signInWith)}
            >
              <SelectTrigger aria-label="Sign in with" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {signInOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value} label={option.label}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>This can't be changed once the pool exists.</FieldDescription>
          </Field>
          <Field data-invalid={!lengthValid || undefined}>
            <FieldLabel htmlFor="user-pool-min-length">Minimum password length</FieldLabel>
            <Input
              id="user-pool-min-length"
              type="number"
              min={shortestMinimum}
              max={longestMinimum}
              className="w-24"
              value={String(policy.minimumLength)}
              onValueChange={(value) => setPolicy({ ...policy, minimumLength: Number(value) })}
              aria-invalid={!lengthValid || undefined}
            />
            {!lengthValid && (
              <FieldError>
                A whole number from {shortestMinimum} to {longestMinimum}.
              </FieldError>
            )}
          </Field>
          <div className="flex flex-col gap-2">
            {requirements.map((requirement) => (
              <div key={requirement.key} className="flex items-center gap-3 text-sm">
                <Switch
                  aria-label={requirement.label}
                  checked={policy[requirement.key]}
                  onCheckedChange={(checked) =>
                    setPolicy({ ...policy, [requirement.key]: checked })
                  }
                />
                <span>{requirement.label}</span>
              </div>
            ))}
          </div>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!name.trim() || !lengthValid || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
