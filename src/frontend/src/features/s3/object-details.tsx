import { useState } from "react"

import type { ObjectRef } from "@/api/s3/client"
import { objectUrl, s3Uri } from "@/api/s3/objects"
import { useCopyObject, useObjectDetails } from "@/api/s3/queries"
import { CopyButton } from "@/components/copy-button"
import { useInstanceChoice } from "@/components/instance-provider"
import { type Pair, pairsProblem, pairsRecord } from "@/components/pairs"
import { PairsEditor } from "@/components/pairs-editor"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { errorMessage, formatDate, formatFileSize } from "@/lib/format"

/** An object's details (HeadObject), its addresses to copy, and its metadata to edit. */
export function ObjectDetails({ instance, object }: { instance: string; object: ObjectRef }) {
  const details = useObjectDetails(instance, object)
  const endpoint = useInstanceChoice().current?.endpoint
  const [editing, setEditing] = useState(false)

  if (details.isPending) return <Skeleton className="h-40" />
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the object's details</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const d = details.data
  const rows: Array<[string, string | undefined]> = [
    ["Size", `${formatFileSize(d.size)} (${d.size} bytes)`],
    ["Content type", d.contentType],
    ["Modified", d.modified && formatDate(d.modified)],
    ["ETag", d.etag],
    ["Version", d.versionId],
    ["Storage class", d.storageClass ?? "STANDARD"],
    ["Encryption", d.encryption],
  ]
  const addresses: Array<[string, string]> = [
    ["Key", object.key],
    ["S3 URI", s3Uri(object.bucket, object.key)],
    ...(endpoint
      ? ([["URL", objectUrl(endpoint, object.bucket, object.key)]] as Array<[string, string]>)
      : []),
  ]
  const metadata = Object.entries(d.metadata)

  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
        {rows
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-mono text-xs break-all">{value}</dd>
            </div>
          ))}
      </dl>

      <section aria-label="Addresses" className="flex flex-col gap-1">
        <h3 className="text-sm font-medium">Addresses</h3>
        {addresses.map(([label, text]) => (
          <div key={label} className="flex items-center gap-2 text-sm">
            <span className="w-14 shrink-0 text-muted-foreground">{label}</span>
            <code className="min-w-0 flex-1 truncate text-xs" title={text}>
              {text}
            </code>
            <CopyButton text={text} what={label === "Key" ? "key" : label} />
          </div>
        ))}
        <p className="text-xs text-muted-foreground">
          The URL answers signed requests only; a presigned URL works anywhere.
        </p>
      </section>

      <section aria-label="Metadata" className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium">Metadata</h3>
          {!editing && (
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
              Edit
            </Button>
          )}
        </div>
        {editing ? (
          <MetadataForm
            instance={instance}
            object={object}
            contentType={d.contentType ?? ""}
            pairs={metadata.map(([key, value]) => ({ key, value }))}
            onDone={() => setEditing(false)}
          />
        ) : metadata.length === 0 ? (
          <p className="text-sm text-muted-foreground">No user metadata.</p>
        ) : (
          <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
            {metadata.map(([key, value]) => (
              <div key={key} className="contents">
                <dt className="font-mono text-xs">{key}</dt>
                <dd className="font-mono text-xs break-all">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
    </div>
  )
}

/**
 * The object's content type and user metadata. Saving copies the object onto
 * itself with the new ones, as S3 changes metadata: a rewrite.
 */
function MetadataForm(props: {
  instance: string
  object: ObjectRef
  contentType: string
  pairs: Pair[]
  onDone: () => void
}) {
  const [contentType, setContentType] = useState(props.contentType)
  const [pairs, setPairs] = useState(props.pairs)
  const copy = useCopyObject(props.instance)
  const problem = pairsProblem(pairs)
  const { bucket, key } = props.object

  async function save() {
    try {
      await copy.mutateAsync({
        from: { bucket, key },
        to: { bucket, key },
        move: false,
        replace: { contentType: contentType.trim() || undefined, metadata: pairsRecord(pairs) },
      })
    } catch {
      return // shown below
    }
    toast.success(`Saved the metadata of ${key}`)
    props.onDone()
  }

  return (
    <div className="flex flex-col gap-3">
      <Input
        aria-label="Content type"
        placeholder="Content type, such as application/json"
        value={contentType}
        onChange={(e) => setContentType(e.target.value)}
      />
      <PairsEditor pairs={pairs} onChange={setPairs} what="metadata" />
      <p className="text-xs text-muted-foreground">
        Saving rewrites the object; in a versioned bucket that makes a new version.
      </p>
      {problem && <FieldError>{problem}</FieldError>}
      {copy.isError && <FieldError>{errorMessage(copy.error)}</FieldError>}
      <div className="flex gap-2">
        <Button size="sm" disabled={problem !== undefined || copy.isPending} onClick={save}>
          {copy.isPending ? "Saving…" : "Save metadata"}
        </Button>
        <Button size="sm" variant="ghost" onClick={props.onDone}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
