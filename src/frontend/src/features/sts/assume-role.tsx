import { useId, useState } from "react"

import type { AssumableRole } from "@/api/sts/client"
import {
  useAssumableRoles,
  useAssumeRole,
  useCallerIdentity,
  useRecordSession,
} from "@/api/sts/queries"
import { type Pair, pairsProblem } from "@/components/pairs"
import { PairsEditor } from "@/components/pairs-editor"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage } from "@/lib/format"
import { CallError } from "./call-error"
import { profileName } from "./credentials"
import {
  CredentialsView,
  forgetSecrets,
  type HeldCredentials,
  holdCredentials,
} from "./credentials-view"
import { DurationField } from "./duration-field"
import { defaultRoleMaximum, lifetimeLabel, parseDuration, shortestSession } from "./lifetimes"
import { type Trust, trustOf } from "./trust"

/** The characters and length AWS allows in a role session name. */
const sessionNamePattern = /^[\w+=,.@-]{2,64}$/

/** The most managed policies AssumeRole takes as session policies. */
const mostPolicyArns = 10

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

/** The managed policy ARNs typed one per line, blank lines dropped. */
function policyArnsOf(typed: string): string[] {
  return typed
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
}

/** A role with what its trust policy says about the caller. */
type PickableRole = AssumableRole & { trust: Trust }

/** A role session that AssumeRole started: who it is, and its credentials. */
type Session = {
  arn: string
  sessionName: string
  sourceIdentity?: string
  credentials: HeldCredentials
}

/**
 * Assumes a role: pick it, name the session, set how long it lasts, and
 * optionally an external ID, a source identity, session tags and session
 * policies. Shows the session's ARN and credentials.
 */
export function AssumeRole({ instance, initialRole }: { instance: string; initialRole?: string }) {
  const roles = useAssumableRoles(instance)
  const identity = useCallerIdentity(instance)

  if (roles.isPending || identity.isPending) {
    return <Skeleton className="h-32" />
  }
  if (roles.isError || identity.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t list roles</AlertTitle>
        <AlertDescription>{errorMessage(roles.error ?? identity.error)}</AlertDescription>
      </Alert>
    )
  }
  if (roles.data.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        There are no IAM roles yet. Create one whose trust policy allows this account, then come
        back.
      </p>
    )
  }
  const pickable = roles.data.map((role) => ({
    ...role,
    trust: trustOf(role.trustPolicy, identity.data.account, identity.data.arn),
  }))
  return <AssumeRoleForm instance={instance} roles={pickable} initialRole={initialRole} />
}

function AssumeRoleForm({
  instance,
  roles,
  initialRole,
}: {
  instance: string
  roles: PickableRole[]
  initialRole?: string
}) {
  const assume = useAssumeRole(instance)
  const recordSession = useRecordSession(instance)
  const [roleArn, setRoleArn] = useState(
    roles.some((role) => role.arn === initialRole) ? (initialRole ?? "") : "",
  )
  const [sessionName, setSessionName] = useState("slipwork")
  const [duration, setDuration] = useState(String(defaultRoleMaximum))
  const [externalId, setExternalId] = useState("")
  const [sourceIdentity, setSourceIdentity] = useState("")
  const [tags, setTags] = useState<Pair[]>([])
  const [policyArns, setPolicyArns] = useState("")
  const [policy, setPolicy] = useState("")
  // The credentials live here only, never in a query or mutation cache.
  const [session, setSession] = useState<Session>()
  const nameId = useId()
  const externalIdId = useId()
  const sourceId = useId()
  const arnsId = useId()
  const policyId = useId()

  const role = roles.find((r) => r.arn === roleArn)
  const maximum = role?.maxSessionSeconds ?? defaultRoleMaximum
  const durationSeconds = parseDuration(duration, shortestSession, maximum)
  const nameValid = sessionNamePattern.test(sessionName)
  const arns = policyArnsOf(policyArns)
  const arnsProblem =
    arns.length > mostPolicyArns ? `At most ${mostPolicyArns} managed policies.` : undefined
  const tagsProblem = tags.length > 0 ? pairsProblem(tags) : undefined
  const problem = policyProblem(policy)
  const ready =
    role !== undefined &&
    nameValid &&
    durationSeconds !== undefined &&
    !problem &&
    !arnsProblem &&
    !tagsProblem
  const assumable = roles.filter((r) => r.trust.assumable)
  const others = roles.filter((r) => !r.trust.assumable)

  function onRoleChange(next: string) {
    setRoleArn(next)
    const picked = roles.find((r) => r.arn === next)
    // An external ID the trust policy names is the one to send; a person can still change it.
    if (picked?.trust.externalId) setExternalId(picked.trust.externalId)
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!ready) return
    setSession(undefined)
    const request = {
      roleArn,
      sessionName,
      durationSeconds,
      policy: policy.trim() || undefined,
      policyArns: arns,
      externalId: externalId.trim() || undefined,
      sourceIdentity: sourceIdentity.trim() || undefined,
      tags,
    }
    const result = await assume.mutateAsync(request).catch(() => undefined)
    if (!result) return
    setSession({
      arn: result.arn,
      sessionName,
      sourceIdentity: result.sourceIdentity,
      credentials: holdCredentials(result.credentials),
    })
    recordSession({
      role: role.name,
      sessionName,
      arn: result.arn,
      expiration: result.credentials.expiration,
    })
    // Drops the result, secrets included, from the mutation; the error, if any, stays.
    assume.reset()
  }

  function onHide() {
    if (session) setSession({ ...session, credentials: forgetSecrets(session.credentials) })
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <Field className="max-w-md">
          <FieldLabel>Role</FieldLabel>
          <Select
            // Null is "nothing chosen yet", which shows the placeholder.
            value={roleArn || null}
            placeholder="Choose a role"
            onValueChange={(next) => onRoleChange((next as string | null) ?? "")}
          >
            <SelectTrigger aria-label="Role" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectLabel>This account may assume</SelectLabel>
                {assumable.map((r) => (
                  <SelectItem key={r.arn} value={r.arn} label={r.name}>
                    {r.name}
                  </SelectItem>
                ))}
              </SelectGroup>
              {others.length > 0 && (
                <SelectGroup>
                  <SelectLabel>Only others may assume</SelectLabel>
                  {others.map((r) => (
                    <SelectItem key={r.arn} value={r.arn} label={r.name} disabled>
                      {r.name}
                      <span className="text-xs text-muted-foreground">
                        {r.trust.principals.join(", ") || "nobody"}
                      </span>
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
            </SelectContent>
          </Select>
          <FieldDescription>
            {role
              ? `Trusts ${role.trust.principals.join(", ")}; sessions last at most ${lifetimeLabel(maximum)}.`
              : "Roles whose trust policy names only a service or another principal can't be picked: STS would refuse them."}
          </FieldDescription>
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
        <DurationField
          value={duration}
          onChange={setDuration}
          min={shortestSession}
          max={maximum}
        />
        <details className="flex flex-col gap-3 rounded-lg border p-3">
          <summary className="cursor-pointer text-sm font-medium">
            More options: external ID, source identity, tags, session policies
          </summary>
          <div className="flex flex-col gap-3 pt-3">
            <Field className="max-w-md">
              <FieldLabel htmlFor={externalIdId}>External ID</FieldLabel>
              <Input
                id={externalIdId}
                autoComplete="off"
                spellCheck={false}
                value={externalId}
                onValueChange={(next) => setExternalId(next)}
              />
              <FieldDescription>
                {role?.trust.externalId
                  ? "Filled in from the role's trust policy, which requires it."
                  : "Only when the role's trust policy requires one (sts:ExternalId)."}
              </FieldDescription>
            </Field>
            <Field className="max-w-md">
              <FieldLabel htmlFor={sourceId}>Source identity</FieldLabel>
              <Input
                id={sourceId}
                autoComplete="off"
                spellCheck={false}
                value={sourceIdentity}
                onValueChange={(next) => setSourceIdentity(next)}
              />
              <FieldDescription>
                Who is behind the session, kept across role chaining. The trust policy must allow
                sts:SetSourceIdentity.
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel>Session tags</FieldLabel>
              <PairsEditor pairs={tags} onChange={setTags} what="tag" />
              <FieldDescription>
                {tagsProblem ?? "The trust policy must allow sts:TagSession."}
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor={arnsId}>Managed session policies (optional)</FieldLabel>
              <Textarea
                id={arnsId}
                spellCheck={false}
                aria-invalid={arnsProblem !== undefined}
                className="min-h-16 font-mono text-xs"
                placeholder="arn:aws:iam::aws:policy/ReadOnlyAccess"
                value={policyArns}
                onChange={(e) => setPolicyArns(e.target.value)}
              />
              <FieldDescription>
                {arnsProblem ??
                  "One policy ARN per line, up to 10. Like a session policy, they only narrow."}
              </FieldDescription>
            </Field>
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
                {problem ??
                  "A policy document that narrows what the session may do: it gets only what both this and the role allow."}
              </FieldDescription>
            </Field>
          </div>
        </details>
        <div>
          <Button type="submit" disabled={!ready || assume.isPending}>
            {assume.isPending ? "Assuming…" : "Assume role"}
          </Button>
        </div>
      </form>
      {assume.isError && <CallError title="Couldn't assume the role" error={assume.error} />}
      {session && (
        <section aria-labelledby="session-title" className="flex flex-col gap-3 border-t pt-4">
          <h3 id="session-title" className="font-medium">
            Role session
          </h3>
          <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Assumed-role ARN</dt>
            <dd className="font-mono text-xs break-all">{session.arn}</dd>
            {session.sourceIdentity && (
              <>
                <dt className="text-muted-foreground">Source identity</dt>
                <dd className="font-mono text-xs break-all">{session.sourceIdentity}</dd>
              </>
            )}
          </dl>
          <CredentialsView
            key={session.credentials.accessKeyId}
            credentials={session.credentials}
            profile={profileName(session.sessionName)}
            onHide={onHide}
          />
        </section>
      )}
    </div>
  )
}
