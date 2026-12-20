import type { VersionRow } from "@/api/s3/objects"
import { useCopyObject, useDeleteVersion, useObjectVersions } from "@/api/s3/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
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

/**
 * One key's versions and delete markers. A version opens in the panel, or is
 * restored by copying it over the key; deleting a version or a delete marker
 * is permanent (deleting the latest delete marker brings the object back).
 */
export function ObjectVersions(props: {
  instance: string
  bucket: string
  objectKey: string
  /** The version the panel shows, if not the latest. */
  shown?: string
  onOpen: (versionId: string | undefined) => void
}) {
  const { instance, bucket, objectKey } = props
  const versions = useObjectVersions(instance, bucket, objectKey)
  const copy = useCopyObject(instance)
  const remove = useDeleteVersion(instance, bucket)

  if (versions.isPending) return <Skeleton className="h-24" />
  if (versions.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list the versions</AlertTitle>
        <AlertDescription>{errorMessage(versions.error)}</AlertDescription>
      </Alert>
    )
  }
  if (versions.data.length <= 1 && versions.data[0]?.versionId === "null") {
    return (
      <p className="text-sm text-muted-foreground">
        One version only: versioning has never been on for this bucket.
      </p>
    )
  }

  async function restore(row: VersionRow) {
    try {
      await copy.mutateAsync({
        from: { bucket, key: objectKey, versionId: row.versionId },
        to: { bucket, key: objectKey },
        move: false,
      })
    } catch (err) {
      toast.error("Couldn't restore the version", { description: errorMessage(err) })
      return
    }
    toast.success(`Restored ${objectKey} to version ${row.versionId}`)
    props.onOpen(undefined)
  }

  return (
    <Table aria-label="Versions">
      <TableHeader>
        <TableRow>
          <TableHead>Version</TableHead>
          <TableHead>Modified</TableHead>
          <TableHead className="w-0" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {versions.data.map((row) => (
          <TableRow
            key={row.versionId}
            data-state={props.shown === row.versionId ? "selected" : undefined}
          >
            <TableCell className="font-mono text-xs">
              {row.deleteMarker ? (
                <span className="text-muted-foreground">{row.versionId.slice(0, 8)}…</span>
              ) : (
                <Button
                  variant="link"
                  className="h-auto px-0 font-mono text-xs"
                  onClick={() => props.onOpen(row.latest ? undefined : row.versionId)}
                >
                  {row.versionId.slice(0, 8)}…
                </Button>
              )}
              {row.latest && <Badge className="ml-2">Latest</Badge>}
              {row.deleteMarker && (
                <Badge variant="outline" className="ml-2">
                  Delete marker
                </Badge>
              )}
            </TableCell>
            <TableCell className="text-xs text-muted-foreground">
              {row.modified && formatDate(row.modified)}
            </TableCell>
            <TableCell>
              <div className="flex justify-end gap-1">
                {!row.latest && !row.deleteMarker && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={copy.isPending}
                    onClick={() => restore(row)}
                  >
                    Restore
                  </Button>
                )}
                <ConfirmDelete
                  what={row.deleteMarker ? "this delete marker" : `version ${row.versionId}`}
                  description={
                    row.deleteMarker && row.latest
                      ? `The object comes back as its previous version.`
                      : "The version is gone for good; this can't be undone."
                  }
                  onConfirm={async () => {
                    await remove.mutateAsync({ bucket, key: objectKey, versionId: row.versionId })
                    if (props.shown === row.versionId) props.onOpen(undefined)
                  }}
                />
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
