import { ShieldCheckIcon } from "lucide-react"

import type { SesAccount } from "@/api/ses/client"
import {
  useDeleteSesSuppressedDestination,
  useRequestSesProductionAccess,
  useSesAccount,
  useSesSuppressedDestinations,
} from "@/api/ses/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { yesNo } from "./labels"
import { SuppressAddressDialog } from "./suppress-address-dialog"

/**
 * What SES says about the account's sending. SES has no operation that lists
 * sent messages, and the emulator delivers none, so this shows the account's
 * send count and limits, and the addresses it won't send to.
 */
export function SentPage() {
  const instance = useHealthyInstance()
  return (
    <section className="flex flex-col gap-6" aria-labelledby="sending-title">
      <div className="flex flex-col gap-4">
        <PageBreadcrumb crumbs={[{ label: "SES" }, { label: "Sending" }]} />
        <h1 id="sending-title" className="font-heading text-lg font-medium">
          Sending
        </h1>
        <p className="text-sm text-muted-foreground">
          The emulator accepts email without delivering it, and SES has no operation that lists sent
          messages, so this page shows what the account reports: how much it has sent, its limits,
          and the addresses it won't send to.
        </p>
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <AccountSection instance={instance} />}
      {instance && <SuppressionSection instance={instance} />}
    </section>
  )
}

function AccountSection({ instance }: { instance: string }) {
  const account = useSesAccount(instance)

  if (account.isPending) {
    return <Skeleton className="h-32" />
  }
  if (account.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the account</AlertTitle>
        <AlertDescription>{errorMessage(account.error)}</AlertDescription>
      </Alert>
    )
  }
  const a = account.data
  const rows = [
    {
      label: "Sent in the last 24 hours",
      value: `${a.sentLast24Hours} of ${a.max24HourSend}`,
    },
    { label: "Maximum send rate", value: `${a.maxSendRate} per second` },
    { label: "Sending enabled", value: yesNo(a.sendingEnabled) },
    { label: "Production access", value: productionAccessLabel(a) },
    { label: "Enforcement status", value: a.enforcementStatus || "—" },
    {
      label: "Suppresses on its own after",
      value: a.suppressedReasons.length > 0 ? a.suppressedReasons.join(", ") : "—",
    },
  ]
  return (
    <section aria-labelledby="account-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 id="account-title" className="font-heading font-medium">
          Account
        </h2>
        {!a.productionAccessEnabled && a.productionAccessReview !== "PENDING" && (
          <RequestProductionAccessButton instance={instance} />
        )}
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

/** Whether the account may send to any address, in words. */
function productionAccessLabel(account: SesAccount): string {
  if (account.productionAccessEnabled) {
    return "Granted: email may go to any address"
  }
  if (account.productionAccessReview === "PENDING") {
    return "Requested, under review"
  }
  return "Sandbox: email may only go to verified identities"
}

/** Asks to leave the sandbox; the emulator grants it within a second. */
function RequestProductionAccessButton({ instance }: { instance: string }) {
  const request = useRequestSesProductionAccess(instance)

  async function onClick() {
    try {
      await request.mutateAsync()
    } catch (err) {
      toast.error("Couldn't request production access", { description: errorMessage(err) })
      return
    }
    toast.success("Requested production access")
  }

  return (
    <Button variant="outline" disabled={request.isPending} onClick={onClick}>
      <ShieldCheckIcon data-icon="inline-start" />
      {request.isPending ? "Requesting…" : "Request production access"}
    </Button>
  )
}

function SuppressionSection({ instance }: { instance: string }) {
  const destinations = useSesSuppressedDestinations(instance)
  const remove = useDeleteSesSuppressedDestination(instance)

  return (
    <section aria-labelledby="suppression-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 id="suppression-title" className="font-heading font-medium">
          Suppression list
        </h2>
        <SuppressAddressDialog instance={instance} />
      </div>
      {destinations.isPending && <Skeleton className="h-16" />}
      {destinations.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't list suppressed addresses</AlertTitle>
          <AlertDescription>{errorMessage(destinations.error)}</AlertDescription>
        </Alert>
      )}
      {destinations.isSuccess && destinations.data.length === 0 && (
        <p className="text-sm text-muted-foreground">No suppressed addresses.</p>
      )}
      {destinations.isSuccess && destinations.data.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Email address</TableHead>
              <TableHead>Reason</TableHead>
              <TableHead>Updated</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {destinations.data.map((d) => (
              <TableRow key={d.email}>
                <TableCell>{d.email}</TableCell>
                <TableCell>{d.reason}</TableCell>
                <TableCell>{formatDate(d.updated)}</TableCell>
                <TableCell>
                  <ConfirmDelete
                    what={`suppressed address "${d.email}"`}
                    description="SES may send to it again."
                    onConfirm={() => remove.mutateAsync(d.email)}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  )
}
