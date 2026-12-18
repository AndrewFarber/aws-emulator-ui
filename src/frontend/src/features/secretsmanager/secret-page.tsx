import { useNavigate, useParams } from "@tanstack/react-router"
import { EyeIcon, EyeOffIcon } from "lucide-react"
import { useEffect, useState } from "react"

import { rotationPending } from "@/api/secretsmanager/changes"
import type { SecretDetails } from "@/api/secretsmanager/client"
import { useRevealSecretValue, useSecret, useSecretVersions } from "@/api/secretsmanager/queries"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance, useInstanceChoice } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage, formatDate } from "@/lib/format"
import { DeleteSecretButton } from "./delete-secret-button"
import { EditDetailsDialog } from "./edit-details-dialog"
import { EditValueDialog } from "./edit-value-dialog"
import { getValueCommand, resolveReference } from "./references"
import { ResourcePolicySection } from "./resource-policy"
import { RestoreSecretButton } from "./restore-secret-button"
import { rotationPolling } from "./rotation"
import { SecretRotationSection } from "./secret-rotation"
import { SecretTags } from "./secret-tags"
import { SecretVersions } from "./secret-versions"
import { ValueView } from "./value-view"

/**
 * One secret, by name or ARN (the RDS console opens it by ARN): its value on
 * request, references to copy, details, tags, versions, rotation and
 * resource policy; restore and delete.
 */
export function SecretPage() {
  const instance = useHealthyInstance()
  const { secret } = useParams({ from: "/secretsmanager/$secret" })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="secret-title">
      {instance ? (
        <SecretView instance={instance} secret={secret} />
      ) : (
        <>
          <SecretCrumbs label={secret} />
          <h1 id="secret-title" className="font-heading text-lg font-medium">
            {secret}
          </h1>
        </>
      )}
    </section>
  )
}

function SecretCrumbs({ label }: { label: string }) {
  const navigate = useNavigate()
  return (
    <PageBreadcrumb
      crumbs={[
        { label: "Secrets Manager", onOpen: () => navigate({ to: "/secretsmanager" }) },
        { label },
      ]}
    />
  )
}

/**
 * Watches a rotation: while a version has AWSPENDING (and isn't current),
 * the secret and its versions are polled, for a minute at most.
 */
function useRotationWatch(instance: string, secret: string) {
  const [pendingSince, setPendingSince] = useState<number>()
  const versions = useSecretVersions(instance, secret)
  const pending = versions.data ? rotationPending(versions.data) : false
  // Measured at each read, so the wait ends even when nothing else changes.
  const { poll, timedOut } = rotationPolling(pendingSince, versions.dataUpdatedAt)
  // The same queries again, polling while a rotation runs.
  useSecretVersions(instance, secret, poll)
  useSecret(instance, secret, poll)

  useEffect(() => {
    if (pending) setPendingSince((since) => since ?? Date.now())
    else setPendingSince(undefined)
  }, [pending])

  return { versions, pending, timedOut }
}

function SecretView({ instance, secret }: { instance: string; secret: string }) {
  const navigate = useNavigate()
  const details = useSecret(instance, secret)
  const reveal = useRevealSecretValue(instance, secret)
  const watch = useRotationWatch(instance, secret)

  if (details.isPending) {
    return (
      <>
        <SecretCrumbs label={secret} />
        <Skeleton className="h-32" />
      </>
    )
  }
  if (details.isError) {
    return (
      <>
        <SecretCrumbs label={secret} />
        <Alert variant="destructive">
          <AlertTitle>Couldn't open secret {secret}</AlertTitle>
          <AlertDescription>{errorMessage(details.error)}</AlertDescription>
        </Alert>
      </>
    )
  }
  // Opened by ARN, the page still names the secret by its name, and calls by it.
  const name = details.data.name || secret
  const scheduled = details.data.deleted !== undefined

  // An immediate deletion leaves nothing to show here; a scheduled one stays,
  // so it can be restored.
  const onDeleted = (force: boolean) => {
    reveal.reset()
    if (force) void navigate({ to: "/secretsmanager" })
  }

  return (
    <>
      <SecretCrumbs label={name} />
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 id="secret-title" className="font-heading text-lg font-medium">
              {name}
            </h1>
            <p className="truncate font-mono text-xs text-muted-foreground">{details.data.arn}</p>
          </div>
          <DeleteSecretButton
            instance={instance}
            secrets={[{ name, scheduled }]}
            variant="label"
            onDeleted={onDeleted}
          />
        </div>
        {scheduled && (
          <ScheduledForDeletion instance={instance} secret={name} details={details.data} />
        )}
        {!scheduled && (
          <section aria-labelledby="value-title" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="value-title" className="font-heading font-medium">
                Value
              </h2>
              <div className="flex gap-2">
                {reveal.data ? (
                  <Button variant="outline" onClick={() => reveal.reset()}>
                    <EyeOffIcon data-icon="inline-start" />
                    Hide value
                  </Button>
                ) : (
                  <Button disabled={reveal.isPending} onClick={() => reveal.mutate()}>
                    <EyeIcon data-icon="inline-start" />
                    {reveal.isPending ? "Revealing…" : "Reveal value"}
                  </Button>
                )}
                <EditValueDialog
                  instance={instance}
                  secret={name}
                  onSaved={() => reveal.reset()}
                />
              </div>
            </div>
            {reveal.data ? (
              <ValueView value={reveal.data} label="Secret value" resolveName={name} />
            ) : (
              <p className="text-xs text-muted-foreground">
                Hidden until you reveal it; reading it calls GetSecretValue. Copy buttons put a
                value on the clipboard only when pressed.
              </p>
            )}
            {reveal.isError && (
              <Alert variant="destructive">
                <AlertTitle>Couldn't read the value</AlertTitle>
                <AlertDescription>{errorMessage(reveal.error)}</AlertDescription>
              </Alert>
            )}
          </section>
        )}
        <References name={name} arn={details.data.arn} />
        <Details instance={instance} secret={name} details={details.data} scheduled={scheduled} />
        {scheduled ? (
          <TagList details={details.data} />
        ) : (
          <SecretTags instance={instance} secret={name} tags={details.data.tags} />
        )}
        <SecretVersions
          instance={instance}
          secret={name}
          versions={watch.versions}
          scheduled={scheduled}
        />
        <SecretRotationSection
          instance={instance}
          secret={name}
          rotation={details.data.rotation}
          pending={watch.pending}
          timedOut={watch.timedOut}
          scheduled={scheduled}
        />
        <ResourcePolicySection instance={instance} secret={name} />
      </div>
    </>
  )
}

function ScheduledForDeletion({
  instance,
  secret,
  details,
}: {
  instance: string
  secret: string
  details: SecretDetails
}) {
  return (
    <Alert>
      <AlertTitle>Scheduled for deletion</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        <span>
          Deletion was requested {details.deleted ? formatDate(details.deleted) : ""}. The secret is
          deleted when its recovery window ends; until then its value can't be read or changed,
          and its name can't be used again.
        </span>
        <RestoreSecretButton instance={instance} secret={secret} />
      </AlertDescription>
    </Alert>
  )
}

/**
 * Ways to point at the secret from elsewhere, each with a copy button: its
 * name, its ARN, a CloudFormation reference to its value, and an AWS CLI
 * command that prints the value from the instance.
 */
function References({ name, arn }: { name: string; arn: string }) {
  const { current } = useInstanceChoice()
  const rows = [
    { label: "Name", text: name, what: "name" },
    { label: "ARN", text: arn, what: "ARN" },
    { label: "CloudFormation", text: resolveReference(name), what: "CloudFormation reference" },
  ]
  if (current?.runDir) {
    rows.push({
      label: "AWS CLI",
      text: getValueCommand(current.runDir, name),
      what: "get-secret-value command",
    })
  }
  return (
    <section aria-labelledby="references-title" className="flex flex-col gap-3">
      <h2 id="references-title" className="font-heading font-medium">
        References
      </h2>
      <dl className="grid grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-1 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 truncate font-mono text-xs" title={row.text}>
              {row.text}
            </dd>
            <dd>
              <CopyButton text={row.text} what={row.what} />
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">
        A field of a JSON value has its own reference beside it once the value is revealed.
      </p>
    </section>
  )
}

function Details({
  instance,
  secret,
  details,
  scheduled,
}: {
  instance: string
  secret: string
  details: SecretDetails
  scheduled: boolean
}) {
  const date = (iso?: string) => (iso ? formatDate(iso) : "—")
  const rows = [
    { label: "Description", value: details.description || "—" },
    { label: "KMS key", value: details.kmsKeyId ?? "aws/secretsmanager (default)" },
    { label: "Managed by", value: details.owningService ?? "—" },
    { label: "Created", value: date(details.created) },
    { label: "Last changed", value: date(details.lastChanged) },
    { label: "Last accessed", value: date(details.lastAccessed) },
  ]
  if (details.deleted) {
    rows.push({ label: "Deletion requested", value: date(details.deleted) })
  }
  return (
    <section aria-labelledby="details-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="details-title" className="font-heading font-medium">
          Details
        </h2>
        {!scheduled && <EditDetailsDialog instance={instance} secret={secret} details={details} />}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 break-words">{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/** A scheduled secret's tags, read-only: nothing about it changes until it's restored. */
function TagList({ details }: { details: SecretDetails }) {
  return (
    <section aria-labelledby="tags-title" className="flex flex-col gap-3">
      <h2 id="tags-title" className="font-heading font-medium">
        Tags
      </h2>
      {details.tags.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tags.</p>
      ) : (
        <ul className="flex flex-col gap-1 font-mono text-xs">
          {details.tags.map((t) => (
            <li key={t.key}>
              {t.key}={t.value}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
