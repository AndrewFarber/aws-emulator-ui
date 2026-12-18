import { useState } from "react"

import { absoluteRecordName, type RecordType, recordTypes } from "@/api/route53/client"
import { useTestDnsAnswer } from "@/api/route53/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { errorMessage } from "@/lib/format"

/** Asks Route 53's DNS what it answers for a name and type in this zone. Changes nothing. */
export function TestDnsAnswer({
  instance,
  zone,
  zoneName,
}: {
  instance: string
  zone: string
  zoneName: string
}) {
  const [name, setName] = useState("")
  const [type, setType] = useState<RecordType>("A")
  const test = useTestDnsAnswer(instance, zone)
  const fullName = absoluteRecordName(name, zoneName)

  function submit(e: React.FormEvent) {
    e.preventDefault()
    test.mutate({ name: fullName, type })
  }

  return (
    <section aria-labelledby="test-title" className="flex flex-col gap-3 rounded-lg border p-4">
      <h2 id="test-title" className="font-heading font-medium">
        Test a record
      </h2>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <Field className="min-w-48 flex-1">
          <FieldLabel htmlFor="test-name">Name to look up</FieldLabel>
          <Input
            id="test-name"
            autoComplete="off"
            spellCheck={false}
            placeholder={`www (looks up ${absoluteRecordName("www", zoneName)})`}
            value={name}
            onValueChange={(next) => setName(next)}
          />
        </Field>
        <Field className="w-32">
          <FieldLabel>Type to look up</FieldLabel>
          <Select
            value={type}
            onValueChange={(next) => setType((next as RecordType | null) ?? "A")}
          >
            <SelectTrigger aria-label="Type to look up" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {recordTypes.map((t) => (
                <SelectItem key={t} value={t} label={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Button type="submit" variant="outline" disabled={test.isPending}>
          {test.isPending ? "Looking up…" : "Look up"}
        </Button>
      </form>
      {test.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't look it up</AlertTitle>
          <AlertDescription>{errorMessage(test.error)}</AlertDescription>
        </Alert>
      )}
      {test.data && (
        <div className="flex flex-col gap-2 text-sm" aria-live="polite">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">Response code</span>
            <Badge variant={test.data.responseCode === "NOERROR" ? "secondary" : "destructive"}>
              {test.data.responseCode}
            </Badge>
            <span className="text-muted-foreground">
              from {test.data.nameserver} over {test.data.protocol}
            </span>
          </div>
          {test.data.recordData.length > 0 ? (
            <pre className="rounded-md bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap break-all">
              {test.data.recordData.join("\n")}
            </pre>
          ) : (
            <p className="text-muted-foreground">No answer.</p>
          )}
        </div>
      )}
    </section>
  )
}
