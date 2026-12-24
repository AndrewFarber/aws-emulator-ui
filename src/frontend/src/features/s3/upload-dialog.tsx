import {
  FileInput,
  FileInputDropzone,
  FileInputItem,
  FileInputItemRemove,
  FileInputList,
  FileInputTrigger,
} from "@ui-sdk/react/file-input"
import { FileIcon, UploadIcon, XIcon } from "lucide-react"
import { useState } from "react"
import { useUpload } from "@/api/s3/queries"
import type { RegionParams } from "@/api/types"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { toast } from "@/components/ui/toast"
import { errorMessage, formatFileSize } from "@/lib/format"

/** Uploads files to s3://bucket/prefix<file name>. */
export function UploadDialog({
  where,
  bucket,
  prefix,
}: {
  where: RegionParams
  bucket: string
  prefix: string
}) {
  const [open, setOpen] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const put = useUpload(where, bucket)
  // Covers the whole loop: put.isPending drops between files, which would
  // re-enable the button and let a second click start a parallel upload.
  const [uploading, setUploading] = useState(false)

  function onOpenChange(next: boolean) {
    if (uploading) return
    setOpen(next)
    if (!next) setFiles([])
  }

  async function upload() {
    if (uploading) return
    setUploading(true)
    let done = 0
    try {
      for (const file of files) {
        const key = prefix + file.name
        try {
          await put.mutateAsync({ key, file })
          done++
        } catch (err) {
          toast.error(`Couldn't upload ${file.name}`, { description: errorMessage(err) })
          // Keep the files that didn't make it, so they can be retried.
          setFiles((current) => current.slice(done))
          return
        }
      }
    } finally {
      setUploading(false)
    }
    toast.success(done === 1 ? `Uploaded ${files[0]?.name}` : `Uploaded ${done} files`)
    setOpen(false)
    setFiles([])
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <UploadIcon data-icon="inline-start" />
        Upload
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Upload files</DialogTitle>
          <DialogDescription className="break-all">
            To s3://{bucket}/{prefix}
          </DialogDescription>
        </DialogHeader>
        <FileInput
          multiple
          value={files}
          onValueChange={(value) => setFiles(value)}
          aria-label="Files to upload"
        >
          <FileInputDropzone className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground data-dragging:border-ring data-dragging:bg-muted/50">
            <UploadIcon className="size-5" aria-hidden="true" />
            <p>Drop files here, or paste them</p>
            <FileInputTrigger render={<Button variant="outline" size="sm" />}>
              Browse files
            </FileInputTrigger>
          </FileInputDropzone>
          <FileInputList
            aria-label="Chosen files"
            className="flex max-h-48 flex-col gap-1 overflow-auto"
          >
            <FileInputItem className="flex items-center gap-2 rounded-md px-2 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
              {({ file }) => (
                <>
                  <FileIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {formatFileSize(file.size)}
                  </span>
                  <FileInputItemRemove
                    aria-label={`Remove ${file.name}`}
                    render={<Button variant="ghost" size="icon-xs" />}
                  >
                    <XIcon />
                  </FileInputItemRemove>
                </>
              )}
            </FileInputItem>
          </FileInputList>
        </FileInput>
        <DialogFooter>
          <Button disabled={files.length === 0 || uploading} onClick={upload}>
            {uploading
              ? "Uploading…"
              : files.length > 1
                ? `Upload ${files.length} files`
                : "Upload"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
