import type { ObjectRef } from "@/api/s3/client"
import { previewOf } from "@/api/s3/objects"
import { useObjectStart } from "@/api/s3/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage, formatFileSize } from "@/lib/format"

/** An object's start, shown as an image, formatted JSON, text or hex: read, never saved. */
export function ObjectPreview({ instance, object }: { instance: string; object: ObjectRef }) {
  const start = useObjectStart(instance, object)
  if (start.isPending) return <Skeleton className="h-40" />
  if (start.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the object</AlertTitle>
        <AlertDescription>{errorMessage(start.error)}</AlertDescription>
      </Alert>
    )
  }
  const preview = previewOf(start.data, object.key)
  return (
    <section aria-label="Preview" className="flex flex-col gap-2">
      {preview.kind === "empty" && (
        <p className="text-sm text-muted-foreground">The object is empty.</p>
      )}
      {preview.kind === "image" && (
        <img src={preview.src} alt={object.key} className="max-h-96 self-start rounded-md border" />
      )}
      {(preview.kind === "json" || preview.kind === "text" || preview.kind === "binary") && (
        <pre className="max-h-[28rem] overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-xs whitespace-pre-wrap break-all">
          {preview.kind === "binary" ? preview.hex : preview.text}
        </pre>
      )}
      <p className="text-xs text-muted-foreground">
        {preview.kind === "binary" && "Not text: its first bytes in hex. "}
        {start.data.truncated &&
          `The first ${formatFileSize(atob(start.data.base64).length)} of ${formatFileSize(start.data.size)}; download it for the rest.`}
      </p>
    </section>
  )
}
