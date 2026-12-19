import { useState } from "react"

import { useDbLogFile, useDbLogFiles } from "@/api/rds/queries"
import { CopyButton } from "@/components/copy-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { errorMessage, formatDate } from "@/lib/format"
import { sizeLabel } from "../sqs/labels"

/** A DB instance's log files: pick one to read its end, and follow it as it grows. */
export function Logs({ instance, identifier }: { instance: string; identifier: string }) {
  const files = useDbLogFiles(instance, identifier)
  const [chosen, setChosen] = useState<string>()
  const [follow, setFollow] = useState(false)
  const name = chosen ?? files.data?.[0]?.name
  const text = useDbLogFile(instance, identifier, name, follow)

  if (files.isPending) return <Skeleton className="h-16" />
  if (files.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t list log files</AlertTitle>
        <AlertDescription>{errorMessage(files.error)}</AlertDescription>
      </Alert>
    )
  }
  if (files.data.length === 0) {
    return <p className="text-sm text-muted-foreground">This database has no log files yet.</p>
  }
  // The end of the file is what a person reads; show its last 400 lines.
  const lines = (text.data ?? "").split("\n")
  const tail = lines.slice(-400).join("\n")
  return (
    <div className="grid gap-3 md:grid-cols-[minmax(0,14rem)_1fr]">
      <ul aria-label="Log files" className="flex flex-col gap-1">
        {files.data.map((file) => (
          <li key={file.name}>
            <Button
              variant={file.name === name ? "secondary" : "ghost"}
              size="sm"
              className="h-auto w-full flex-col items-start py-1 text-left"
              aria-current={file.name === name}
              onClick={() => setChosen(file.name)}
            >
              <span className="font-mono text-xs break-all">{file.name}</span>
              <span className="text-xs text-muted-foreground">
                {sizeLabel(file.size)}
                {file.lastWritten
                  ? ` · ${formatDate(new Date(file.lastWritten).toISOString())}`
                  : ""}
              </span>
            </Button>
          </li>
        ))}
      </ul>
      <section aria-label={`Log file ${name ?? ""}`} className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <Label>
            <Switch aria-label="Follow" checked={follow} onCheckedChange={setFollow} />
            Follow
          </Label>
          {text.data !== undefined && <CopyButton text={text.data} what="log file" />}
          {lines.length > 400 && (
            <span className="text-xs text-muted-foreground">The last 400 lines</span>
          )}
        </div>
        {text.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn&apos;t read {name}</AlertTitle>
            <AlertDescription>{errorMessage(text.error)}</AlertDescription>
          </Alert>
        ) : text.isPending ? (
          <Skeleton className="h-32" />
        ) : (
          <pre className="max-h-[32rem] overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap">
            {tail || "(empty)"}
          </pre>
        )}
      </section>
    </div>
  )
}
