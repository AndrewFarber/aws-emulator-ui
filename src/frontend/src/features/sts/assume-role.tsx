import { useId, useState } from "react"

import { useAssumableRoles, useAssumeRole } from "@/api/sts/queries"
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
import { Textarea } from "@/components/ui/textarea"
import { errorMessage } from "@/lib/format"
import { CallError } from "./call-error"
import {
  CredentialsView,
  forgetSecrets,
  type HeldCredentials,
  holdCredentials,
} from "./credentials-view"
import { DurationField, longestSession, parseDuration } from "./duration-field"

/** The characters and length AWS allows in a role session name. */
const sessionNamePattern = /^[\w+=,.@-]{2,64}$/

/** Why a session policy can't be sent, or undefined when it's empty or valid JSON. */
function policyProblem(policy: string): string | undefined {
  if (policy.trim() === "") return undefined
  try {
    JSON.parse(policy)
  } catch {
    return "The session policy isn't valid JSON."
  }
  return undefined
}

/** A role session that AssumeRole started: who it is, and its credentials. */
type Session = { arn: string; credentials: HeldCredentials }

/**
 * Assumes a role: pick it, name the session, set how long it lasts and,
 * optionally, a session policy. Shows the session's ARN and credentials.
 */
export function AssumeRole({ instance }: { instance: string }) {
  const roles = useAssumableRoles(instance)
  const assume = useAssumeRole(instance)
  const [roleArn, setRoleArn] = useState("")
  const [sessionName, setSessionName] = useState("slipwork")
  const [duration, setDuration] = useState(String(longestSession))
  const [policy, setPolicy] = useState("")
  // The credentials live here only, never in a query or mutation cache.
  const [session, setSession] = useState<Session>()
  const nameId = useId()
  const policyId = useId()

  const durationSeconds = parseDuration(duration)
  const nameValid = sessionNamePattern.test(sessionName)
  const problem = policyProblem(policy)
  const ready = roleArn !== "" && nameValid && durationSeconds !== undefined && !problem

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!ready) return
    setSession(undefined)
    const request = { roleArn, sessionName, durationSeconds, policy: policy.trim() || undefined }
    const result = await assume.mutateAsync(request).catch(() => undefined)
    if (!result) return
    setSession({ arn: result.arn, credentials: holdCredentials(result.credentials) })
    // Drops the result, secrets included, from the mutation; the error, if any, stays.
    assume.reset()
  }

  function onHide() {
    if (session) setSession({ ...session, credentials: forgetSecrets(session.credentials) })
  }

  if (roles.isPending) {
    return <Skeleton className="h-32" />
  }
  if (roles.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list roles</AlertTitle>
        <AlertDescription>{errorMessage(roles.error)}</AlertDescription>
      </Alert>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {roles.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          There are no IAM roles yet. Create one whose trust policy allows this account, then come
          back.
        </p>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-3">
          <Field className="max-w-md">
            <FieldLabel>Role</FieldLabel>
            <Select
              // Null is "nothing chosen yet", which shows the placeholder.
              value={roleArn || null}
              placeholder="Choose a role"
              onValueChange={(next) => setRoleArn((next as string | null) ?? "")}
            >
              <SelectTrigger aria-label="Role" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {roles.data.map((role) => (
                  <SelectItem key={role.arn} value={role.arn} label={role.name}>
                    {role.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field className="max-w-md">
            <FieldLabel htmlFor={nameId}>Session name</FieldLabel>
            <Input
              id={nameId}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={!nameValid}
              value={sessionName}
              onValueChange={(next) => setSessionName(next)}
            />
            <FieldDescription>
              2 to 64 letters, digits or the characters + = , . @ _ -
            </FieldDescription>
          </Field>
          <DurationField value={duration} onChange={setDuration} />
          <Field>
            <FieldLabel htmlFor={policyId}>Session policy (optional)</FieldLabel>
            <Textarea
              id={policyId}
              spellCheck={false}
              aria-invalid={problem !== undefined}
              className="min-h-24 font-mono text-xs"
              placeholder='{"Version": "2012-10-17", "Statement": [...]}'
              value={policy}
              onChange={(e) => setPolicy(e.target.value)}
            />
            <FieldDescription>
              {problem ?? "A policy document that narrows what the session may do."}
            </FieldDescription>
          </Field>
          <div>
            <Button type="submit" disabled={!ready || assume.isPending}>
              {assume.isPending ? "Assuming…" : "Assume role"}
            </Button>
          </div>
        </form>
      )}
      {assume.isError && <CallError title="Couldn't assume the role" error={assume.error} />}
      {session && (
        <section aria-labelledby="session-title" className="flex flex-col gap-3 border-t pt-4">
          <h3 id="session-title" className="font-medium">
            Role session
          </h3>
          <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Assumed-role ARN</dt>
            <dd className="font-mono text-xs break-all">{session.arn}</dd>
          </dl>
          <CredentialsView
            key={session.credentials.accessKeyId}
            credentials={session.credentials}
            onHide={onHide}
          />
        </section>
      )}
    </div>
  )
}
