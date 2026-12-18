import { EyeIcon, EyeOffIcon, XIcon } from "lucide-react"
import { useState } from "react"

import type { ParameterDetails } from "@/api/ssm/client"
import {
  useDecryptedValue,
  useDeleteParameter,
  useParameter,
  useParameterHistory,
} from "@/api/ssm/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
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
import { errorMessage, formatDate } from "@/lib/format"
import { EditValueDialog } from "./edit-value-dialog"

/** One parameter: its value, details and history, with edit and delete. */
export function ParameterPanel({
  instance,
  name,
  onClose,
}: {
  instance: string
  name: string
  onClose: () => void
}) {
  const parameter = useParameter(instance, name)
  const remove = useDeleteParameter(instance)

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
          {parameter.data && (
            <EditValueDialog instance={instance} name={name} type={parameter.data.type} />
          )}
          <ConfirmDelete
            what={`parameter ${name}`}
            description="Every version of it is deleted."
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
          <Value instance={instance} parameter={parameter.data} />
          <Details instance={instance} parameter={parameter.data} />
          <History instance={instance} name={name} />
        </>
      )}
    </aside>
  )
}

/**
 * The current value. A SecureString's stays hidden until Reveal, which
 * decrypts it; nothing is decrypted before that.
 */
function Value({ instance, parameter }: { instance: string; parameter: ParameterDetails }) {
  const secure = parameter.type === "SecureString"
  const [revealed, setRevealed] = useState(false)
  const decrypted = useDecryptedValue(instance, parameter.name, secure && revealed)

  let shown: React.ReactNode = parameter.value
  if (secure && !revealed) {
    shown = <span className="text-muted-foreground">Hidden. Reveal decrypts it.</span>
  } else if (secure && decrypted.isPending) {
    shown = <Skeleton className="h-4 w-32" />
  } else if (secure && decrypted.isError) {
    shown = <span className="text-destructive">{errorMessage(decrypted.error)}</span>
  } else if (secure) {
    shown = decrypted.data
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-medium">Value</h3>
        {secure && (
          <Button variant="outline" size="sm" onClick={() => setRevealed(!revealed)}>
            {revealed ? (
              <EyeOffIcon data-icon="inline-start" />
            ) : (
              <EyeIcon data-icon="inline-start" />
            )}
            {revealed ? "Hide" : "Reveal"}
          </Button>
        )}
      </div>
      <pre className="max-h-48 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap break-all">
        {shown}
      </pre>
      {parameter.type === "StringList" && (
        <p className="text-xs text-muted-foreground">A StringList: values separated by commas.</p>
      )}
    </div>
  )
}

function Details({ instance, parameter }: { instance: string; parameter: ParameterDetails }) {
  // GetParameter has no description; the newest version in the history does.
  const history = useParameterHistory(instance, parameter.name)
  const description = history.data?.[0]?.description
  const rows = [
    { label: "Description", value: description || "—" },
    { label: "Type", value: parameter.type },
    { label: "Version", value: String(parameter.version) },
    { label: "Data type", value: parameter.dataType || "—" },
    { label: "Last modified", value: formatDate(parameter.modified) },
    { label: "ARN", value: parameter.arn },
  ]
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {rows.map((row) => (
        <div key={row.label} className="contents">
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd className="font-mono text-xs leading-5 break-all">{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Every version, newest first. SecureString values stay hidden here. */
function History({ instance, name }: { instance: string; name: string }) {
  const history = useParameterHistory(instance, name)

  let body: React.ReactNode
  if (history.isPending) {
    body = <Skeleton className="h-16" />
  } else if (history.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the history</AlertTitle>
        <AlertDescription>{errorMessage(history.error)}</AlertDescription>
      </Alert>
    )
  } else {
    body = (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="text-right">Version</TableHead>
            <TableHead>Value</TableHead>
            <TableHead>Modified</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {history.data.map((v) => (
            <TableRow key={v.version}>
              <TableCell className="text-right tabular-nums">{v.version}</TableCell>
              <TableCell className="max-w-48 truncate font-mono text-xs">
                {v.type === "SecureString" ? (
                  <span className="font-sans text-muted-foreground">Hidden</span>
                ) : (
                  v.value
                )}
              </TableCell>
              <TableCell className="text-muted-foreground">{formatDate(v.modified)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">History</h3>
      {body}
    </div>
  )
}
