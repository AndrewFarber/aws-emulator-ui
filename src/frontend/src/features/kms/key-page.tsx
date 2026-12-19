import { useNavigate, useParams } from "@tanstack/react-router"
import { PowerIcon, PowerOffIcon, RotateCcwIcon } from "lucide-react"

import type { KmsKeyDetails } from "@/api/kms/client"
import {
  useCancelKmsKeyDeletion,
  useDisableKmsKey,
  useEnableKmsKey,
  useKmsKey,
  useKmsKeyAliases,
} from "@/api/kms/queries"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { errorMessage, formatDate } from "@/lib/format"
import { KeyAliases } from "./key-aliases"
import { KeyStateBadge, usageLabel } from "./key-labels"
import {
  EditDescriptionDialog,
  KeyPolicy,
  KeyTags,
  LastUsed,
  PublicKey,
  Rotation,
} from "./key-sections"
import { hasPublicKey } from "./kms-data"
import { ScheduleDeletionButton } from "./schedule-deletion-button"
import { TryKey } from "./try-key"

/** One key: its details and aliases; enable, disable, schedule or cancel deletion; try it. */
export function KeyPage() {
  const instance = useHealthyInstance()
  const { key } = useParams({ from: "/kms/keys/$key" })
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="key-title">
      <PageBreadcrumb
        crumbs={[{ label: "KMS", onOpen: () => navigate({ to: "/kms/keys" }) }, { label: key }]}
      />
      {instance ? (
        <KeyView instance={instance} keyId={key} />
      ) : (
        <h1 id="key-title" className="font-heading text-lg font-medium">
          {key}
        </h1>
      )}
    </section>
  )
}

function KeyView({ instance, keyId }: { instance: string; keyId: string }) {
  const details = useKmsKey(instance, keyId)
  const aliases = useKmsKeyAliases(instance, keyId)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open key {keyId}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const key = details.data
  // The key's name for people: its first alias, or its ID.
  const label = aliases.data?.[0]?.name ?? key.id
  const pendingDeletion = key.state === "PendingDeletion"

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 id="key-title" className="font-heading text-lg font-medium">
              {label}
            </h1>
            <KeyStateBadge state={key.state} />
            {key.awsManaged && <Badge variant="outline">AWS managed</Badge>}
          </div>
          <div className="flex min-w-0 items-center gap-1">
            <p className="truncate font-mono text-xs text-muted-foreground">{key.arn}</p>
            <CopyButton text={key.arn} what="key's ARN" />
          </div>
        </div>
        {/* AWS manages its own keys; nothing here can change them. */}
        {!key.awsManaged && !pendingDeletion && (
          <div className="flex gap-2">
            <EnableDisableButton instance={instance} keyId={key.id} state={key.state} />
            <ScheduleDeletionButton instance={instance} keyId={key.id} label={label} />
          </div>
        )}
      </div>
      {pendingDeletion && <PendingDeletion instance={instance} details={key} label={label} />}
      <Details instance={instance} details={key} />
      <LastUsed instance={instance} details={key} />
      <KeyAliases instance={instance} keyId={key.id} awsManaged={key.awsManaged} />
      {/* Only symmetric encryption keys rotate automatically or on demand. */}
      {key.spec === "SYMMETRIC_DEFAULT" && !key.awsManaged && (
        <Rotation instance={instance} details={key} />
      )}
      {hasPublicKey(key.spec) && <PublicKey instance={instance} details={key} />}
      {key.state === "Enabled" ? (
        <TryKey instance={instance} details={key} />
      ) : (
        <p className="text-sm text-muted-foreground">
          Only an enabled key can be tried; this one is {key.state}.
        </p>
      )}
      <KeyPolicy instance={instance} details={key} />
      <KeyTags instance={instance} details={key} />
    </div>
  )
}

/** Enables a disabled key, or disables an enabled one. Either can be undone. */
function EnableDisableButton({
  instance,
  keyId,
  state,
}: {
  instance: string
  keyId: string
  state: string
}) {
  const enable = useEnableKmsKey(instance)
  const disable = useDisableKmsKey(instance)

  async function onEnable() {
    try {
      await enable.mutateAsync(keyId)
    } catch (err) {
      toast.error("Couldn't enable the key", { description: errorMessage(err) })
      return
    }
    toast.success("Enabled the key")
  }

  async function onDisable() {
    try {
      await disable.mutateAsync(keyId)
    } catch (err) {
      toast.error("Couldn't disable the key", { description: errorMessage(err) })
      return
    }
    toast.success("Disabled the key")
  }

  if (state === "Enabled") {
    return (
      <Button variant="outline" disabled={disable.isPending} onClick={onDisable}>
        <PowerOffIcon data-icon="inline-start" />
        {disable.isPending ? "Disabling…" : "Disable"}
      </Button>
    )
  }
  if (state === "Disabled") {
    return (
      <Button variant="outline" disabled={enable.isPending} onClick={onEnable}>
        <PowerIcon data-icon="inline-start" />
        {enable.isPending ? "Enabling…" : "Enable"}
      </Button>
    )
  }
  // Other states (PendingImport, Unavailable, …) can't be switched from here.
  return null
}

function PendingDeletion({
  instance,
  details,
  label,
}: {
  instance: string
  details: KmsKeyDetails
  label: string
}) {
  const cancel = useCancelKmsKeyDeletion(instance)

  async function onCancel() {
    try {
      await cancel.mutateAsync(details.id)
    } catch (err) {
      toast.error(`Couldn't cancel deletion of ${label}`, { description: errorMessage(err) })
      return
    }
    toast.success(`Cancelled deletion of ${label}`, {
      description: "The key is disabled; enable it to use it again.",
    })
  }

  return (
    <Alert>
      <AlertTitle>Pending deletion</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        <span>
          The key is deleted {details.deletionDate ? formatDate(details.deletionDate) : "soon"}.
          Until then it can't be used, and the deletion can be cancelled. A cancelled key stays
          disabled until you enable it.
        </span>
        <Button variant="outline" size="sm" disabled={cancel.isPending} onClick={onCancel}>
          <RotateCcwIcon data-icon="inline-start" />
          {cancel.isPending ? "Cancelling…" : "Cancel deletion"}
        </Button>
      </AlertDescription>
    </Alert>
  )
}

function Details({ instance, details }: { instance: string; details: KmsKeyDetails }) {
  const algorithms = [
    ...details.encryptionAlgorithms,
    ...details.signingAlgorithms,
    ...details.macAlgorithms,
  ]
  const rows: { label: string; value: React.ReactNode }[] = [
    {
      label: "Key ID",
      value: (
        <span className="inline-flex items-center gap-1">
          <span className="font-mono text-xs">{details.id}</span>
          <CopyButton text={details.id} what="key's ID" />
        </span>
      ),
    },
    {
      label: "Description",
      value: (
        <span className="inline-flex items-center gap-1">
          {details.description ?? "—"}
          {!details.awsManaged && <EditDescriptionDialog instance={instance} details={details} />}
        </span>
      ),
    },
    { label: "Key spec", value: details.spec },
    { label: "Usage", value: `${usageLabel(details.usage)} (${details.usage})` },
    { label: "State", value: details.state },
    { label: "Origin", value: details.origin },
    { label: "Managed by", value: details.awsManaged ? "AWS" : "You (customer managed)" },
    { label: "Created", value: details.created ? formatDate(details.created) : "—" },
    { label: "Algorithms", value: algorithms.length > 0 ? algorithms.join(", ") : "—" },
  ]
  if (details.deletionDate) {
    rows.push({ label: "Deletion date", value: formatDate(details.deletionDate) })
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
    </section>
  )
}
