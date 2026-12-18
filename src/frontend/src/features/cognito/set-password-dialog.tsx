import { KeyRoundIcon } from "lucide-react"
import { useState } from "react"

import type { PoolUser } from "@/api/cognito/client"
import { useSetUserPassword } from "@/api/cognito/queries"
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
import { userLabel } from "./user-label"

/**
 * Sets a user's password with AdminSetUserPassword: permanent (the user is
 * CONFIRMED) or temporary (they must choose a new one at their next sign-in).
 */
export function SetPasswordDialog({
  instance,
  pool,
  user,
}: {
  instance: string
  pool: string
  user: PoolUser
}) {
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState("")
  const [permanent, setPermanent] = useState(true)
  const setUserPassword = useSetUserPassword(instance, pool)
  const label = userLabel(user)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setPassword("")
      setPermanent(true)
      setUserPassword.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await setUserPassword.mutateAsync({ username: user.username, password, permanent })
    } catch {
      return // shown under the form
    }
    toast.success(`Set the password of ${label}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger
        render={<Button variant="outline" size="sm" aria-label={`Set password for ${label}`} />}
      >
        <KeyRoundIcon data-icon="inline-start" />
        Set password
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Set password for {label}</DialogTitle>
            <DialogDescription>It must follow the pool's password policy.</DialogDescription>
          </DialogHeader>
          <Field data-invalid={setUserPassword.isError || undefined}>
            <FieldLabel htmlFor="cognito-set-password">New password</FieldLabel>
            <Input
              id="cognito-set-password"
              type="password"
              autoFocus
              autoComplete="new-password"
              required
              value={password}
              onValueChange={(value) => setPassword(value)}
              aria-invalid={setUserPassword.isError || undefined}
            />
            {setUserPassword.isError && (
              <FieldError>{errorMessage(setUserPassword.error)}</FieldError>
            )}
          </Field>
          <div className="flex items-center gap-3 text-sm">
            <Switch aria-label="Permanent" checked={permanent} onCheckedChange={setPermanent} />
            <span>
              {permanent
                ? "Permanent: the user is confirmed and signs in with it"
                : "Temporary: the user must choose a new one when signing in"}
            </span>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={!password || setUserPassword.isPending}>
              {setUserPassword.isPending ? "Setting…" : "Set password"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
