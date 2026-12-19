import { LogInIcon } from "lucide-react"
import { useState } from "react"

import type { SignInOutcome, SignInTokens, UserPoolDetails } from "@/api/cognito/client"
import { useAppClients, useCognitoNewPassword, useCognitoSignIn } from "@/api/cognito/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage } from "@/lib/format"
import { TokensView } from "./tokens-view"

/** A NEW_PASSWORD_REQUIRED challenge waiting for its answer. */
type PendingChallenge = { session: string; username: string; requiredAttributes: string[] }

/**
 * Signs a user in to the pool through one of its app clients, with
 * USER_PASSWORD_AUTH, answers a NEW_PASSWORD_REQUIRED challenge, and shows the
 * tokens. Tokens live in this component's state only.
 */
export function SignInTab({
  instance,
  pool,
  initialUsername,
}: {
  instance: string
  pool: UserPoolDetails
  /** A user to start from, when Sign in as on Users opened this tab. */
  initialUsername?: string
}) {
  const clients = useAppClients(instance, pool.id)
  const signIn = useCognitoSignIn(instance)
  const newPassword = useCognitoNewPassword(instance)
  const [chosenClient, setChosenClient] = useState<string | undefined>(undefined)
  const [username, setUsername] = useState(initialUsername ?? "")
  const [password, setPassword] = useState("")
  const [nextPassword, setNextPassword] = useState("")
  const [challenge, setChallenge] = useState<PendingChallenge | undefined>(undefined)
  const [otherChallenge, setOtherChallenge] = useState<string | undefined>(undefined)
  const [tokens, setTokens] = useState<SignInTokens | undefined>(undefined)

  if (clients.isPending) {
    return <Skeleton className="h-32" />
  }
  if (clients.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list app clients</AlertTitle>
        <AlertDescription>{errorMessage(clients.error)}</AlertDescription>
      </Alert>
    )
  }
  if (clients.data.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Signing in goes through an app client. Create one in the App clients tab first.
      </p>
    )
  }

  // The first client until people choose another.
  const clientId = chosenClient ?? clients.data[0].id
  const client = clients.data.find((c) => c.id === clientId)
  const allowsPasswords = client?.authFlows.includes("ALLOW_USER_PASSWORD_AUTH") ?? false

  /** Keeps what a sign-in step answered in local state, never in a cache. */
  function show(outcome: SignInOutcome) {
    setPassword("")
    setNextPassword("")
    setChallenge(undefined)
    setOtherChallenge(undefined)
    setTokens(undefined)
    if (outcome.kind === "tokens") setTokens(outcome.tokens)
    if (outcome.kind === "newPasswordRequired") setChallenge(outcome)
    if (outcome.kind === "otherChallenge") setOtherChallenge(outcome.challenge)
  }

  async function onSignIn(e: React.FormEvent) {
    e.preventDefault()
    newPassword.reset()
    let outcome: SignInOutcome
    try {
      outcome = await signIn.mutateAsync({ pool: pool.id, clientId, username, password })
    } catch {
      return // shown below the form
    }
    signIn.reset()
    show(outcome)
  }

  async function onNewPassword(e: React.FormEvent) {
    e.preventDefault()
    if (!challenge) return
    let outcome: SignInOutcome
    try {
      outcome = await newPassword.mutateAsync({
        pool: pool.id,
        clientId,
        username: challenge.username,
        session: challenge.session,
        newPassword: nextPassword,
      })
    } catch {
      return // shown below the form
    }
    newPassword.reset()
    show(outcome)
  }

  function signOut() {
    setTokens(undefined)
    setChallenge(undefined)
    setOtherChallenge(undefined)
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={onSignIn} className="flex max-w-md flex-col gap-3">
        <Field>
          <FieldLabel>App client</FieldLabel>
          <Select
            value={clientId}
            onValueChange={(next) => setChosenClient((next as string | null) ?? clientId)}
          >
            <SelectTrigger aria-label="App client" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {clients.data.map((c) => (
                <SelectItem key={c.id} value={c.id} label={c.name}>
                  {c.name} <span className="font-mono text-xs text-muted-foreground">{c.id}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {client?.hasSecret && (
            <FieldDescription>
              This client has a secret: the SECRET_HASH is computed here, in the app.
            </FieldDescription>
          )}
        </Field>
        {!allowsPasswords && (
          <Alert>
            <AlertTitle>This client doesn't allow USER_PASSWORD_AUTH</AlertTitle>
            <AlertDescription>
              Choose another client, or create one that allows username and password sign-in.
            </AlertDescription>
          </Alert>
        )}
        <Field>
          <FieldLabel htmlFor="cognito-sign-in-username">Username</FieldLabel>
          <Input
            id="cognito-sign-in-username"
            autoComplete="off"
            spellCheck={false}
            required
            value={username}
            onValueChange={(value) => setUsername(value)}
          />
          {pool.signInWith === "email" && (
            <FieldDescription>This pool signs in with the email address.</FieldDescription>
          )}
        </Field>
        <Field>
          <FieldLabel htmlFor="cognito-sign-in-password">Password</FieldLabel>
          <Input
            id="cognito-sign-in-password"
            type="password"
            autoComplete="off"
            required
            value={password}
            onValueChange={(value) => setPassword(value)}
          />
        </Field>
        <div>
          <Button type="submit" disabled={!username || !password || signIn.isPending}>
            <LogInIcon data-icon="inline-start" />
            {signIn.isPending ? "Signing in…" : "Sign in"}
          </Button>
        </div>
        {signIn.isError && (
          <Alert variant="destructive">
            <AlertTitle>Couldn't sign in</AlertTitle>
            <AlertDescription>{errorMessage(signIn.error)}</AlertDescription>
          </Alert>
        )}
      </form>

      {challenge && (
        <form
          onSubmit={onNewPassword}
          aria-labelledby="new-password-title"
          className="flex max-w-md flex-col gap-3 rounded-lg border p-4"
        >
          <h2 id="new-password-title" className="font-heading font-medium">
            Choose a new password
          </h2>
          <p className="text-sm text-muted-foreground">
            Cognito answered with NEW_PASSWORD_REQUIRED: the password was temporary.
          </p>
          {challenge.requiredAttributes.length > 0 && (
            <p className="text-sm text-muted-foreground">
              The pool also requires {challenge.requiredAttributes.join(", ")}, which this form
              doesn't ask for; the answer may be refused.
            </p>
          )}
          <Field>
            <FieldLabel htmlFor="cognito-new-password">New password</FieldLabel>
            <Input
              id="cognito-new-password"
              type="password"
              autoFocus
              autoComplete="new-password"
              required
              value={nextPassword}
              onValueChange={(value) => setNextPassword(value)}
            />
          </Field>
          <div>
            <Button type="submit" disabled={!nextPassword || newPassword.isPending}>
              {newPassword.isPending ? "Setting…" : "Set new password"}
            </Button>
          </div>
          {newPassword.isError && (
            <Alert variant="destructive">
              <AlertTitle>Couldn't set the new password</AlertTitle>
              <AlertDescription>{errorMessage(newPassword.error)}</AlertDescription>
            </Alert>
          )}
        </form>
      )}

      {otherChallenge && (
        <Alert>
          <AlertTitle>Cognito asked for {otherChallenge}</AlertTitle>
          <AlertDescription>
            This challenge isn't answered here; call RespondToAuthChallenge from the catalog.
          </AlertDescription>
        </Alert>
      )}

      {tokens && <TokensView tokens={tokens} onSignOut={signOut} />}
    </div>
  )
}
