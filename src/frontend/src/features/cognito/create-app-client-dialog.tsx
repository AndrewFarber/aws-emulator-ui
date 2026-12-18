import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { useCreateAppClient } from "@/api/cognito/queries"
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
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** The auth flows a client can allow, and what each lets an app do. */
const authFlowOptions = [
  { flow: "ALLOW_USER_PASSWORD_AUTH", label: "Username and password (the Sign in tab uses it)" },
  { flow: "ALLOW_REFRESH_TOKEN_AUTH", label: "Refresh tokens" },
  { flow: "ALLOW_USER_SRP_AUTH", label: "Secure Remote Password (SRP)" },
  { flow: "ALLOW_ADMIN_USER_PASSWORD_AUTH", label: "Server-side admin sign-in" },
]

/** The flows a new client allows unless people change them. */
const defaultAuthFlows = ["ALLOW_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"]

/** Creates an app client: its name, whether it has a secret, and the flows it allows. */
export function CreateAppClientDialog({ instance, pool }: { instance: string; pool: string }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [generateSecret, setGenerateSecret] = useState(false)
  const [authFlows, setAuthFlows] = useState(defaultAuthFlows)
  const create = useCreateAppClient(instance, pool)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setGenerateSecret(false)
      setAuthFlows(defaultAuthFlows)
      create.reset()
    }
  }

  function setFlow(flow: string, allowed: boolean) {
    const others = authFlows.filter((f) => f !== flow)
    setAuthFlows(allowed ? [...others, flow] : others)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await create.mutateAsync({ name: name.trim(), generateSecret, authFlows })
    } catch {
      return // shown under the form
    }
    toast.success(`Created app client "${name.trim()}"`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create app client
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create app client</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="cognito-client-name">App client name</FieldLabel>
            <Input
              id="cognito-client-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
            />
          </Field>
          <div className="flex items-center gap-3 text-sm">
            <Switch
              aria-label="Generate a client secret"
              checked={generateSecret}
              onCheckedChange={setGenerateSecret}
            />
            <span>Generate a client secret (for server-side apps; sign-ins then need it)</span>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">Auth flows</legend>
            {authFlowOptions.map((option) => (
              <div key={option.flow} className="flex items-center gap-3 text-sm">
                <Switch
                  aria-label={option.flow}
                  checked={authFlows.includes(option.flow)}
                  onCheckedChange={(checked) => setFlow(option.flow, checked)}
                />
                <span>
                  <span className="font-mono text-xs">{option.flow}</span>
                  <span className="text-muted-foreground"> — {option.label}</span>
                </span>
              </div>
            ))}
          </fieldset>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!name.trim() || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
