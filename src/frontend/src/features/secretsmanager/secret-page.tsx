import { useNavigate, useParams } from "@tanstack/react-router"
import { EyeIcon, EyeOffIcon, RotateCcwIcon } from "lucide-react"

import type { SecretDetails, SecretValue } from "@/api/secretsmanager/client"
import {
  useRestoreSecret,
  useRevealSecretValue,
  useSecret,
  useSecretVersions,
} from "@/api/secretsmanager/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { toast } from "@/components/ui/toast"
import { errorMessage, formatDate } from "@/lib/format"
import { DeleteSecretButton } from "./delete-secret-button"
import { NewValueDialog } from "./new-value-dialog"

/** One secret: its details, its value on request, its versions; restore and delete. */
export function SecretPage() {
  const instance = useHealthyInstance()
  const { secret } = useParams({ from: "/secretsmanager/$secret" })
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="secret-title">
      <PageBreadcrumb
        crumbs={[
          { label: "Secrets Manager", onOpen: () => navigate({ to: "/secretsmanager" }) },
          { label: secret },
        ]}
      />
      {instance ? (
        <SecretView instance={instance} secret={secret} />
      ) : (
        <h1 id="secret-title" className="font-heading text-lg font-medium">
          {secret}
        </h1>
      )}
    </section>
  )
}

function SecretView({ instance, secret }: { instance: string; secret: string }) {
  const navigate = useNavigate()
  const details = useSecret(instance, secret)
  const reveal = useRevealSecretValue(instance, secret)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open secret {secret}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const scheduled = details.data.deleted !== undefined

  // An immediate deletion leaves nothing to show here; a scheduled one stays,
  // so it can be restored.
  const onDeleted = (force: boolean) => {
    reveal.reset()
    if (force) void navigate({ to: "/secretsmanager" })
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 id="secret-title" className="font-heading text-lg font-medium">
            {secret}
          </h1>
          <p className="truncate font-mono text-xs text-muted-foreground">{details.data.arn}</p>
        </div>
        <div className="flex gap-2">
          {!scheduled && (
            <NewValueDialog instance={instance} secret={secret} onSaved={() => reveal.reset()} />
          )}
          <DeleteSecretButton
            instance={instance}
            secret={secret}
            scheduled={scheduled}
            withLabel
            onDeleted={onDeleted}
          />
        </div>
      </div>
      {scheduled && (
        <ScheduledForDeletion instance={instance} secret={secret} details={details.data} />
      )}
      <Details details={details.data} />
      {!scheduled && (
        <section aria-labelledby="value-title" className="flex flex-col gap-3">
          <h2 id="value-title" className="font-heading font-medium">
            Value
          </h2>
          {reveal.data ? (
            <div className="flex flex-col gap-3">
              <div>
                <Button variant="outline" onClick={() => reveal.reset()}>
                  <EyeOffIcon data-icon="inline-start" />
                  Hide
                </Button>
              </div>
              <ValueView value={reveal.data} />
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div>
                <Button disabled={reveal.isPending} onClick={() => reveal.mutate()}>
                  <EyeIcon data-icon="inline-start" />
                  {reveal.isPending ? "Revealing…" : "Reveal value"}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Hidden until you reveal it; reading it calls GetSecretValue.
              </p>
            </div>
          )}
          {reveal.isError && (
            <Alert variant="destructive">
              <AlertTitle>Couldn't read the value</AlertTitle>
              <AlertDescription>{errorMessage(reveal.error)}</AlertDescription>
            </Alert>
          )}
        </section>
      )}
      <Versions instance={instance} secret={secret} />
    </div>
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
  const restore = useRestoreSecret(instance)

  async function onRestore() {
    try {
      await restore.mutateAsync(secret)
    } catch (err) {
      toast.error(`Couldn't restore ${secret}`, { description: errorMessage(err) })
      return
    }
    toast.success(`Restored ${secret}`)
  }

  return (
    <Alert>
      <AlertTitle>Scheduled for deletion</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        <span>
          Deletion was requested {details.deleted ? formatDate(details.deleted) : ""}. The secret is
          deleted when its recovery window ends; until then its value can't be read or changed.
        </span>
        <Button variant="outline" size="sm" disabled={restore.isPending} onClick={onRestore}>
          <RotateCcwIcon data-icon="inline-start" />
          {restore.isPending ? "Restoring…" : "Restore"}
        </Button>
      </AlertDescription>
    </Alert>
  )
}

function Details({ details }: { details: SecretDetails }) {
  const date = (iso?: string) => (iso ? formatDate(iso) : "—")
  const rows = [
    { label: "Description", value: details.description ?? "—" },
    { label: "Created", value: date(details.created) },
    { label: "Last changed", value: date(details.lastChanged) },
    { label: "Last accessed", value: date(details.lastAccessed) },
    { label: "KMS key", value: details.kmsKeyId ?? "aws/secretsmanager (default)" },
  ]
  if (details.deleted) {
    rows.push({ label: "Deletion requested", value: date(details.deleted) })
  }
  return (
    <section aria-labelledby="details-title" className="flex flex-col gap-3">
      <h2 id="details-title" className="font-heading font-medium">
        Details
      </h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 break-words">{row.value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="text-sm font-medium">Tags</h3>
      {details.tags.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tags.</p>
      ) : (
        <KeyValueTable label="Tags" entries={details.tags.map((t) => [t.key, t.value])} />
      )}
    </section>
  )
}

/**
 * A secret string's key/value pairs, when it's a JSON object whose values are
 * all plain (strings, numbers, booleans or null); otherwise undefined.
 */
function flatPairs(text: string): [string, string][] | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return undefined
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return undefined
  }
  const entries = Object.entries(parsed)
  const plain = (v: unknown) => v === null || ["string", "number", "boolean"].includes(typeof v)
  if (!entries.every(([, v]) => plain(v))) {
    return undefined
  }
  return entries.map(([key, v]) => [key, String(v)])
}

function ValueView({ value }: { value: SecretValue }) {
  if (value.binaryBytes !== undefined) {
    return <p className="text-sm">Binary, {value.binaryBytes} bytes.</p>
  }
  const text = value.text ?? ""
  const pairs = flatPairs(text)
  if (pairs) {
    return <KeyValueTable label="Secret value" entries={pairs} />
  }
  return (
    <pre className="max-h-64 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap">
      {text}
    </pre>
  )
}

function KeyValueTable({ label, entries }: { label: string; entries: [string, string][] }) {
  return (
    <Table aria-label={label}>
      <TableHeader>
        <TableRow>
          <TableHead>Key</TableHead>
          <TableHead>Value</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map(([key, value]) => (
          <TableRow key={key}>
            <TableCell className="font-mono text-xs">{key}</TableCell>
            <TableCell className="font-mono text-xs break-all whitespace-pre-wrap">
              {value}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function Versions({ instance, secret }: { instance: string; secret: string }) {
  const versions = useSecretVersions(instance, secret)

  let body: React.ReactNode
  if (versions.isPending) {
    body = <Skeleton className="h-16" />
  } else if (versions.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list versions</AlertTitle>
        <AlertDescription>{errorMessage(versions.error)}</AlertDescription>
      </Alert>
    )
  } else {
    body = (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Version ID</TableHead>
            <TableHead>Stages</TableHead>
            <TableHead>Created</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {versions.data.map((v) => (
            <TableRow key={v.id}>
              <TableCell className="font-mono text-xs">{v.id}</TableCell>
              <TableCell>
                <div className="flex flex-wrap gap-1">
                  {v.stages.map((stage) => (
                    <Badge key={stage} variant={stage === "AWSCURRENT" ? "default" : "secondary"}>
                      {stage}
                    </Badge>
                  ))}
                </div>
              </TableCell>
              <TableCell className="text-muted-foreground tabular-nums">
                {v.created ? formatDate(v.created) : "—"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <section aria-labelledby="versions-title" className="flex flex-col gap-3">
      <h2 id="versions-title" className="font-heading font-medium">
        Versions
      </h2>
      {body}
    </section>
  )
}
