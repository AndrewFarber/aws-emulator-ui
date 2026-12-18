import { PlusIcon } from "lucide-react"
import { useState } from "react"

import type { NewPoolUser, UserPoolDetails } from "@/api/cognito/client"
import { useCreatePoolUser } from "@/api/cognito/queries"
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
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/**
 * Creates a user with AdminCreateUser. In a pool that signs in with email, the
 * email is the username. With no temporary password, Cognito generates one,
 * which nobody sees: set a password afterwards.
 */
export function CreateUserDialog({ instance, pool }: { instance: string; pool: UserPoolDetails }) {
  const [open, setOpen] = useState(false)
  const [username, setUsername] = useState("")
  const [email, setEmail] = useState("")
  const [temporaryPassword, setTemporaryPassword] = useState("")
  const create = useCreatePoolUser(instance, pool.id)
  const emailIsUsername = pool.signInWith === "email"

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setUsername("")
      setEmail("")
      setTemporaryPassword("")
      create.reset()
    }
  }

  // In an email pool, the one field is both the username and the email attribute.
  const user: NewPoolUser = emailIsUsername
    ? { username: email.trim(), email: email.trim(), temporaryPassword }
    : { username: username.trim(), email: email.trim(), temporaryPassword }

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
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create user</DialogTitle>
            <DialogDescription>
              No invitation is sent (MessageAction SUPPRESS). The user starts in
              FORCE_CHANGE_PASSWORD.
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
          <Field>
            <FieldLabel htmlFor="cognito-new-temporary-password">Temporary password</FieldLabel>
            <Input
              id="cognito-new-temporary-password"
              type="password"
              autoComplete="new-password"
              value={temporaryPassword}
              onValueChange={(value) => setTemporaryPassword(value)}
            />
            <FieldDescription>
              Leave empty to have Cognito generate one, then use Set password.
            </FieldDescription>
          </Field>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!user.username || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
