import { PlusIcon } from "lucide-react"
import { useState } from "react"

import type { NewPoolUser, UserPoolDetails } from "@/api/cognito/client"
import { useCreatePoolUser, usePoolGroups } from "@/api/cognito/queries"
import { type Pair, pairsProblem } from "@/components/pairs"
import { PairsEditor } from "@/components/pairs-editor"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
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
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/**
 * Creates a user ready to sign in, in one go: AdminCreateUser with its email
 * (verified), its attributes (custom: ones included) and a password; a
 * permanent password makes it CONFIRMED at once; then its groups. In a pool
 * that signs in with email, the email is the username. No message is sent.
 */
export function CreateUserDialog({ instance, pool }: { instance: string; pool: UserPoolDetails }) {
  const [open, setOpen] = useState(false)
  const [username, setUsername] = useState("")
  const [email, setEmail] = useState("")
  const [emailVerified, setEmailVerified] = useState(true)
  const [password, setPassword] = useState("")
  const [permanent, setPermanent] = useState(true)
  const [attributes, setAttributes] = useState<Pair[]>([])
  const [groups, setGroups] = useState<string[]>([])
  const create = useCreatePoolUser(instance, pool.id)
  const poolGroups = usePoolGroups(instance, pool.id)
  const emailIsUsername = pool.signInWith === "email"

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setUsername("")
      setEmail("")
      setPassword("")
      setAttributes([])
      setGroups([])
      create.reset()
    }
  }

  const attributesProblem = attributes.length > 0 ? pairsProblem(attributes) : undefined
  // In an email pool, the one field is both the username and the email attribute.
  const user: NewPoolUser = {
    username: emailIsUsername ? email.trim() : username.trim(),
    email: email.trim() || undefined,
    emailVerified,
    password: password || undefined,
    permanent,
    attributes,
    groups,
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await create.mutateAsync(user)
    } catch {
      return // shown under the form
    }
    toast.success(`Created user "${user.username}"`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create user
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create user</DialogTitle>
            <DialogDescription>
              No invitation is sent (MessageAction SUPPRESS). With a permanent password the user is
              CONFIRMED and can sign in at once.
            </DialogDescription>
          </DialogHeader>
          {!emailIsUsername && (
            <Field>
              <FieldLabel htmlFor="cognito-new-username">Username</FieldLabel>
              <Input
                id="cognito-new-username"
                autoFocus
                autoComplete="off"
                spellCheck={false}
                required
                value={username}
                onValueChange={(value) => setUsername(value)}
              />
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="cognito-new-email">Email</FieldLabel>
            <Input
              id="cognito-new-email"
              type="email"
              autoFocus={emailIsUsername}
              autoComplete="off"
              spellCheck={false}
              required={emailIsUsername}
              value={email}
              onValueChange={(value) => setEmail(value)}
            />
            <FieldDescription>
              {emailIsUsername
                ? "This pool signs in with email, so the email is the username."
                : "Optional; stored as the email attribute."}
            </FieldDescription>
          </Field>
          {email.trim() !== "" && (
            <Label>
              <Switch
                aria-label="Email verified"
                checked={emailVerified}
                onCheckedChange={setEmailVerified}
              />
              Email verified
            </Label>
          )}
          <Field>
            <FieldLabel htmlFor="cognito-new-password">Password</FieldLabel>
            <Input
              id="cognito-new-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onValueChange={(value) => setPassword(value)}
            />
            <FieldDescription>
              Leave empty to have Cognito generate one nobody sees, then use Set password.
            </FieldDescription>
          </Field>
          {password !== "" && (
            <Label>
              <Switch
                aria-label="Permanent password"
                checked={permanent}
                onCheckedChange={setPermanent}
              />
              Permanent: CONFIRMED at once (off: changed at the first sign-in)
            </Label>
          )}
          <Field>
            <FieldLabel>Other attributes (optional)</FieldLabel>
            <PairsEditor pairs={attributes} onChange={setAttributes} what="attribute" />
            <FieldDescription>
              {attributesProblem ??
                "Standard ones (name, phone_number) or the pool's custom: ones."}
            </FieldDescription>
          </Field>
          {(poolGroups.data ?? []).length > 0 && (
            <fieldset className="flex flex-col gap-1 text-sm">
              <legend className="mb-1 font-medium">Groups</legend>
              {(poolGroups.data ?? []).map((group) => (
                <Label key={group.name}>
                  <Checkbox
                    checked={groups.includes(group.name)}
                    onCheckedChange={(on) =>
                      setGroups((list) =>
                        on === true ? [...list, group.name] : list.filter((g) => g !== group.name),
                      )
                    }
                  />
                  {group.name}
                </Label>
              ))}
            </fieldset>
          )}
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button
              type="submit"
              disabled={!user.username || attributesProblem !== undefined || create.isPending}
            >
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
