import { EyeIcon, EyeOffIcon, XIcon } from "lucide-react"
import { useState } from "react"

import type { ParameterDetails, ParameterSummary } from "@/api/ssm/client"
import { useDecryptedValue, useDeleteParameter, useParameter } from "@/api/ssm/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { errorMessage, formatDate } from "@/lib/format"
import { CreateParameterDialog } from "./create-parameter-dialog"
import { EditParameterDialog } from "./edit-parameter-dialog"
import { ParameterHistory } from "./parameter-history"
import { ParameterReferences } from "./parameter-references"
import { ParameterTags } from "./parameter-tags"
import { showValue } from "./values"

/**
 * One parameter: its value (a SecureString's hidden until Reveal), what to
 * copy, then its details, history and tags; with Edit, Duplicate and Delete.
 * summary is the list's entry for it, which holds its description, key and
 * the rest DescribeParameters says.
 */
export function ParameterPanel({
  instance,
  name,
  summary,
  onOpen,
  onClose,
}: {
  instance: string
  name: string
  summary: ParameterSummary | undefined
  onOpen: (name: string) => void
  onClose: () => void
}) {
  const parameter = useParameter(instance, name)
  const remove = useDeleteParameter(instance)
  const secure = parameter.data?.type === "SecureString"
  // Revealing decrypts the value; it is never cached, and the panel's key
  // (the name) drops it when another parameter opens.
  const [revealed, setRevealed] = useState(false)
  const decrypted = useDecryptedValue(instance, name, secure && revealed)
  // The value as shown, or undefined while a SecureString's is hidden or decrypting.
  const shownValue = secure ? (revealed ? decrypted.data : undefined) : parameter.data?.value

  return (
    <aside
      aria-labelledby="parameter-title"
      className="flex min-w-0 flex-col gap-4 rounded-lg border p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 id="parameter-title" className="font-heading font-medium break-all">
          {name}
        </h2>
        <div className="flex shrink-0 items-center gap-1">
          {parameter.data && summary && (
            <>
              <EditParameterDialog
                instance={instance}
                parameter={summary}
                value={secure ? undefined : parameter.data.value}
              />
              <CreateParameterDialog
                instance={instance}
                source={{
                  parameter: summary,
                  value: secure ? undefined : parameter.data.value,
                }}
                onCreated={onOpen}
              />
            </>
          )}
          <ConfirmDelete
            what={`parameter ${name}`}
            description="Every version of it is deleted, with its labels and tags."
            onConfirm={async () => {
              await remove.mutateAsync(name)
              onClose()
            }}
          />
          <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
            <XIcon />
          </Button>
        </div>
      </div>
      {parameter.isPending && <Skeleton className="h-32" />}
      {parameter.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't open parameter {name}</AlertTitle>
          <AlertDescription>{errorMessage(parameter.error)}</AlertDescription>
        </Alert>
      )}
      {parameter.data && (
        <>
          <Value
            parameter={parameter.data}
            revealed={revealed}
            onReveal={setRevealed}
            decrypted={decrypted}
          />
          {summary && <ParameterReferences parameter={summary} value={shownValue} />}
          <Tabs defaultValue="details">
            <TabsList aria-label="Parameter">
              <TabsTrigger value="details">Details</TabsTrigger>
              <TabsTrigger value="history">History</TabsTrigger>
              <TabsTrigger value="tags">Tags</TabsTrigger>
            </TabsList>
            <TabsContent value="details" className="pt-2">
              <Details parameter={parameter.data} summary={summary} />
            </TabsContent>
            <TabsContent value="history" className="pt-2">
              <ParameterHistory instance={instance} name={name} />
            </TabsContent>
            <TabsContent value="tags" className="pt-2">
              <ParameterTags instance={instance} name={name} />
            </TabsContent>
          </Tabs>
        </>
      )}
    </aside>
  )
}

/**
 * The current value, formatted when it is JSON. A SecureString's stays
 * hidden until Reveal, which decrypts it; nothing is decrypted before that.
 */
function Value({
  parameter,
  revealed,
  onReveal,
  decrypted,
}: {
  parameter: ParameterDetails
  revealed: boolean
  onReveal: (revealed: boolean) => void
  decrypted: ReturnType<typeof useDecryptedValue>
}) {
  const secure = parameter.type === "SecureString"

  let shown: React.ReactNode
  let json = false
  if (secure && !revealed) {
    shown = <span className="text-muted-foreground">Hidden. Reveal decrypts it.</span>
  } else if (secure && decrypted.isPending) {
    shown = <Skeleton className="h-4 w-32" />
  } else if (secure && decrypted.isError) {
    shown = <span className="text-destructive">{errorMessage(decrypted.error)}</span>
  } else {
    const value = showValue(secure ? (decrypted.data ?? "") : parameter.value)
    json = value.kind === "json"
    shown = value.text
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-medium">Value{json && " (JSON, formatted)"}</h3>
        {secure && (
          <Button variant="outline" size="sm" onClick={() => onReveal(!revealed)}>
            {revealed ? (
              <EyeOffIcon data-icon="inline-start" />
            ) : (
              <EyeIcon data-icon="inline-start" />
            )}
            {revealed ? "Hide" : "Reveal"}
          </Button>
        )}
      </div>
      <pre className="max-h-64 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap break-all">
        {shown}
      </pre>
      {parameter.type === "StringList" && (
        <p className="text-xs text-muted-foreground">A StringList: values separated by commas.</p>
      )}
    </div>
  )
}

/** What DescribeParameters and GetParameter say of the current version. */
function Details({
  parameter,
  summary,
}: {
  parameter: ParameterDetails
  summary: ParameterSummary | undefined
}) {
  const rows: Array<[string, string | undefined]> = [
    ["Description", summary?.description],
    ["Type", parameter.type],
    ["Version", String(parameter.version)],
    ["Tier", summary?.tier],
    ["Data type", parameter.dataType],
    ["KMS key", parameter.type === "SecureString" ? summary?.keyId : undefined],
    ["Allowed pattern", summary?.allowedPattern],
    ["Policies", summary?.policies.join(", ")],
    ["Last modified", formatDate(parameter.modified)],
    ["Modified by", summary?.modifiedBy],
    ["ARN", parameter.arn],
  ]
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {rows
        .filter(([, value]) => value)
        .map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-mono text-xs leading-5 break-all">{value}</dd>
          </div>
        ))}
    </dl>
  )
}
