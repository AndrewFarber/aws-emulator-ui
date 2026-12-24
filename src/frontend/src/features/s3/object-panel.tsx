import { XIcon } from "lucide-react"
import type { ObjectRef } from "@/api/s3/client"
import { useDeleteVersion } from "@/api/s3/queries"
import type { RegionParams } from "@/api/types"
import { ConfirmButton } from "@/components/confirm-button"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { CopyObjectDialog } from "./copy-object-dialog"
import { ObjectDetails } from "./object-details"
import { ObjectPreview } from "./object-preview"
import { ObjectTags } from "./object-tags"
import { ObjectVersions } from "./object-versions"
import { PresignDialog } from "./presign-dialog"

/**
 * The chosen object beside the list: its preview, details, tags and versions,
 * and what can be done with it. Showing an older version, it shows that
 * version; its actions act on the object as it is now.
 */
export function ObjectPanel(props: {
  where: RegionParams
  object: ObjectRef
  /** Shows another object or version: after a move, or from the Versions tab. */
  onOpen: (object: ObjectRef) => void
  onClose: () => void
}) {
  const { where, object } = props
  const { bucket, key } = object
  const remove = useDeleteVersion(where, bucket)
  const name = key.split("/").pop() || key

  return (
    <aside
      aria-label={`Object ${key}`}
      className="flex min-w-0 flex-col gap-3 rounded-lg border p-4 lg:sticky lg:top-4 lg:self-start"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="truncate font-heading font-medium" title={key}>
            {name}
          </h2>
          {object.versionId && (
            <Badge variant="outline" className="mt-1">
              Version {object.versionId.slice(0, 8)}…, not the latest
            </Badge>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close the object"
          onClick={props.onClose}
        >
          <XIcon />
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        <PresignDialog where={where} object={object} />
        {(["copy", "move", "rename"] as const).map((mode) => (
          <CopyObjectDialog
            key={mode}
            where={where}
            bucket={bucket}
            objectKey={key}
            mode={mode}
            onDone={(to) => mode !== "copy" && props.onOpen(to)}
          />
        ))}
        <ConfirmButton
          trigger={<Button variant="outline" size="sm" />}
          title={`Delete ${key}?`}
          description="In a versioned bucket, this leaves a delete marker and keeps the versions; otherwise it can't be undone."
          confirmLabel="Delete"
          agentConfirm={`Deletes s3://${bucket}/${key}`}
          done={`Deleted ${key}`}
          failed={`Couldn't delete ${key}`}
          onConfirm={async () => {
            await remove.mutateAsync({ bucket, key })
            props.onClose()
          }}
        >
          Delete
        </ConfirmButton>
      </div>

      {/* Keyed by the object, so each one opens on its preview. */}
      <Tabs key={`${key}@${object.versionId ?? ""}`} defaultValue="preview">
        <TabsList aria-label="About the object">
          <TabsTrigger value="preview">Preview</TabsTrigger>
          <TabsTrigger value="details">Details</TabsTrigger>
          <TabsTrigger value="tags">Tags</TabsTrigger>
          <TabsTrigger value="versions">Versions</TabsTrigger>
        </TabsList>
        <TabsContent value="preview" className="pt-3">
          <ObjectPreview where={where} object={object} />
        </TabsContent>
        <TabsContent value="details" className="pt-3">
          <ObjectDetails where={where} object={object} />
        </TabsContent>
        <TabsContent value="tags" className="pt-3">
          <ObjectTags where={where} object={object} />
        </TabsContent>
        <TabsContent value="versions" className="pt-3">
          <ObjectVersions
            where={where}
            bucket={bucket}
            objectKey={key}
            shown={object.versionId}
            onOpen={(versionId) => props.onOpen({ bucket, key, versionId })}
          />
        </TabsContent>
      </Tabs>
    </aside>
  )
}
