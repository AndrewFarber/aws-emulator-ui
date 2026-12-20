import { useNavigate, useParams } from "@tanstack/react-router"
import { Trash2Icon, UploadIcon } from "lucide-react"

import type { SesIdentityDetails } from "@/api/ses/client"
import { useDeleteSesIdentity, usePublishDkimRecords, useSesIdentity } from "@/api/ses/queries"
import { ConfirmButton } from "@/components/confirm-button"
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
import { identityTypeLabel, VerificationBadge, yesNo } from "./labels"
import { SendEmailDialog } from "./send-email-dialog"

/** One email identity: its verification, DKIM records, policies, and a test send. */
export function EmailIdentityPage() {
  const instance = useHealthyInstance()
  const { identity } = useParams({ from: "/ses/identities/$identity" })
  const navigate = useNavigate()
  const openIdentities = () => navigate({ to: "/ses/identities" })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="identity-title">
      <PageBreadcrumb
        crumbs={[
          { label: "SES" },
          { label: "Identities", onOpen: openIdentities },
          { label: identity },
        ]}
      />
      {instance ? (
        <IdentityView instance={instance} identity={identity} onDeleted={openIdentities} />
      ) : (
        <h1 id="identity-title" className="font-heading text-lg font-medium">
          {identity}
        </h1>
      )}
    </section>
  )
}

function IdentityView({
  instance,
  identity,
  onDeleted,
}: {
  instance: string
  identity: string
  onDeleted: () => void
}) {
  const details = useSesIdentity(instance, identity)
  const deleteIdentity = useDeleteSesIdentity(instance)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open identity {identity}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const i = details.data

  async function remove() {
    await deleteIdentity.mutateAsync(identity)
    onDeleted()
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 id="identity-title" className="font-heading text-lg font-medium break-all">
            {i.name}
          </h1>
          <Badge variant="outline">{identityTypeLabel(i.type)}</Badge>
          <VerificationBadge status={i.verificationStatus} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SendEmailDialog instance={instance} identity={i} />
          <ConfirmButton
            trigger={<Button variant="outline" />}
            title={`Delete identity "${i.name}"?`}
            description="SES stops accepting email from it. This can't be undone."
            confirmLabel="Delete"
            agentConfirm={`Permanently deletes identity "${i.name}"`}
            done={`Deleted identity "${i.name}"`}
            failed={`Couldn't delete identity "${i.name}"`}
            onConfirm={remove}
          >
            <Trash2Icon data-icon="inline-start" />
            Delete identity
          </ConfirmButton>
        </div>
      </div>
      <VerificationNote instance={instance} identity={i} />
      <Details identity={i} />
      {i.dkimRecords.length > 0 && <DkimRecords identity={i} />}
      <Policies policies={i.policies} />
    </div>
  )
}

/** What the emulator needs before it reports the identity verified. */
function VerificationNote({
  instance,
  identity,
}: {
  instance: string
  identity: SesIdentityDetails
}) {
  const publish = usePublishDkimRecords(instance)

  if (identity.verificationStatus === "SUCCESS") {
    return null
  }

  async function publishRecords() {
    try {
      const zone = await publish.mutateAsync(identity)
      toast.success(`Added the DKIM records to hosted zone ${zone}`)
    } catch {
      return // shown in the note
    }
  }

  if (identity.type === "EMAIL_ADDRESS") {
    return (
      <Alert>
        <AlertTitle>Verifying</AlertTitle>
        <AlertDescription>
          The emulator verifies an email address on its own a few seconds after it's created, and
          sends no verification message. In AWS, the address's owner has to follow the link SES
          emails them.
        </AlertDescription>
      </Alert>
    )
  }
  return (
    <Alert>
      <AlertTitle>Waiting for the DKIM records</AlertTitle>
      <AlertDescription className="flex flex-col gap-2">
        <p>
          The emulator verifies a domain a few seconds after the DKIM CNAME records below appear in
          a Route 53 hosted zone on this instance that answers for {identity.name}. Create the
          hosted zone first if there isn't one, then add the records.
        </p>
        <Button
          variant="outline"
          size="sm"
          className="w-fit"
          disabled={publish.isPending}
          onClick={publishRecords}
        >
          <UploadIcon data-icon="inline-start" />
          {publish.isPending ? "Adding…" : "Add the records to Route 53"}
        </Button>
        {publish.isError && <p className="text-destructive">{errorMessage(publish.error)}</p>}
      </AlertDescription>
    </Alert>
  )
}

function Details({ identity }: { identity: SesIdentityDetails }) {
  const rows = [
    {
      label: "Verification status",
      value: <VerificationBadge status={identity.verificationStatus} />,
    },
    { label: "Verified for sending", value: yesNo(identity.verifiedForSending) },
    {
      label: "Last checked",
      value: identity.lastChecked ? formatDate(identity.lastChecked) : "—",
    },
    { label: "Last check's error", value: identity.verificationError ?? "—" },
    { label: "DKIM status", value: <VerificationBadge status={identity.dkimStatus} /> },
    { label: "DKIM signing", value: identity.dkimSigningEnabled ? "Enabled" : "Disabled" },
    {
      label: "MAIL FROM domain",
      value: identity.mailFromDomain
        ? `${identity.mailFromDomain} (${identity.mailFromStatus ?? "unknown"})`
        : "Default (amazonses.com)",
    },
  ]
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

/** The CNAME records Easy DKIM asks the domain's owner to publish. */
function DkimRecords({ identity }: { identity: SesIdentityDetails }) {
  return (
    <section aria-labelledby="dkim-title" className="flex flex-col gap-3">
      <h2 id="dkim-title" className="font-heading font-medium">
        DKIM records
      </h2>
      <p className="text-sm text-muted-foreground">
        Add these CNAME records to the DNS of {identity.name}.
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Value</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {identity.dkimRecords.map((r) => (
            <TableRow key={r.name}>
              <TableCell className="font-mono text-xs">{r.name}</TableCell>
              <TableCell>CNAME</TableCell>
              <TableCell className="font-mono text-xs">{r.value}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  )
}

/** The identity's sending authorization policies, each as its JSON document. */
function Policies({ policies }: { policies: Record<string, string> }) {
  const names = Object.keys(policies).sort()
  return (
    <section aria-labelledby="policies-title" className="flex flex-col gap-3">
      <h2 id="policies-title" className="font-heading font-medium">
        Policies
      </h2>
      {names.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No sending authorization policies: only this account may send from the identity.
        </p>
      ) : (
        names.map((name) => (
          <div key={name} className="flex flex-col gap-1">
            <h3 className="text-sm font-medium">{name}</h3>
            <pre className="overflow-x-auto rounded-md border bg-muted p-3 font-mono text-xs">
              {prettyJson(policies[name])}
            </pre>
          </div>
        ))
      )}
    </section>
  )
}

/** A JSON document indented for reading, or as it is when it isn't JSON. */
function prettyJson(document: string): string {
  try {
    return JSON.stringify(JSON.parse(document), null, 2)
  } catch {
    return document
  }
}
