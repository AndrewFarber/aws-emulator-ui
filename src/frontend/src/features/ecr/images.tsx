import { PackageIcon, UploadIcon } from "lucide-react"
import { useState } from "react"

import type { EcrImage } from "@/api/ecr/client"
import { useDeleteEcrImage, useEcrImages, usePushEcrTestImage } from "@/api/ecr/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { FieldError } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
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
import { errorMessage, formatDate, formatFileSize } from "@/lib/format"

/** How many hex characters of a digest the table shows. */
const shortDigestLength = 12

/** A digest shortened for the table: sha256:0123456789ab… */
function shortDigest(digest: string): string {
  const [algorithm, hex] = digest.split(":")
  if (!hex) return digest
  return `${algorithm}:${hex.slice(0, shortDigestLength)}…`
}

/** A repository's images: list them, delete one, or push a test image. */
export function Images({ instance, repository }: { instance: string; repository: string }) {
  const images = useEcrImages(instance, repository)

  let body: React.ReactNode
  if (images.isPending) {
    body = <Skeleton className="h-16" />
  } else if (images.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list images</AlertTitle>
        <AlertDescription>{errorMessage(images.error)}</AlertDescription>
      </Alert>
    )
  } else if (images.data.length === 0) {
    body = (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <PackageIcon />
          </EmptyMedia>
          <EmptyTitle>No images yet</EmptyTitle>
          <EmptyDescription>Push a test image here, or push one with Docker.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  } else {
    body = <ImageTable instance={instance} repository={repository} images={images.data} />
  }

  return (
    <section aria-labelledby="images-title" className="flex flex-col gap-3">
      <h2 id="images-title" className="font-heading font-medium">
        Images
      </h2>
      <PushTestImage instance={instance} repository={repository} />
      {body}
    </section>
  )
}

function ImageTable({
  instance,
  repository,
  images,
}: {
  instance: string
  repository: string
  images: EcrImage[]
}) {
  const remove = useDeleteEcrImage(instance, repository)
  // The scan column only appears once some image has been scanned.
  const scanned = images.some((image) => image.scanStatus !== undefined)

  return (
    <Table aria-label="Images">
      <TableHeader>
        <TableRow>
          <TableHead>Tags</TableHead>
          <TableHead>Digest</TableHead>
          <TableHead>Size</TableHead>
          <TableHead>Pushed</TableHead>
          {scanned && <TableHead>Scan</TableHead>}
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {images.map((image) => (
          <TableRow key={image.digest}>
            <TableCell>
              <div className="flex flex-wrap gap-1">
                {image.tags.length === 0 && <span className="text-muted-foreground">untagged</span>}
                {image.tags.map((tag) => (
                  <Badge key={tag} variant="secondary">
                    {tag}
                  </Badge>
                ))}
              </div>
            </TableCell>
            <TableCell>
              {/* The full digest shows on hover, and is what a screen reader reads. */}
              <code className="font-mono text-xs" title={image.digest}>
                <span aria-hidden="true">{shortDigest(image.digest)}</span>
                <span className="sr-only">{image.digest}</span>
              </code>
            </TableCell>
            <TableCell>{formatFileSize(image.sizeBytes)}</TableCell>
            <TableCell>{formatDate(image.pushedAt)}</TableCell>
            {scanned && <TableCell>{image.scanStatus ?? "—"}</TableCell>}
            <TableCell>
              <ConfirmDelete
                what={`image ${shortDigest(image.digest)}`}
                description={
                  image.tags.length > 0
                    ? `Its tags (${image.tags.join(", ")}) go with it. This can't be undone.`
                    : "This can't be undone."
                }
                onConfirm={() => remove.mutateAsync(image.digest)}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/**
 * Pushes a tiny test image (one empty layer) through ECR's own layer API, so
 * images can be tried out without Docker.
 */
function PushTestImage({ instance, repository }: { instance: string; repository: string }) {
  const [tag, setTag] = useState("test")
  const push = usePushEcrTestImage(instance, repository)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const imageTag = tag.trim()
    try {
      await push.mutateAsync(imageTag)
    } catch {
      return // shown under the form
    }
    toast.success(`Pushed a test image as ${repository}:${imageTag}`)
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Test image tag"
          autoComplete="off"
          spellCheck={false}
          className="w-48"
          value={tag}
          onValueChange={(value) => setTag(value)}
        />
        <Button type="submit" variant="outline" disabled={!tag.trim() || push.isPending}>
          <UploadIcon data-icon="inline-start" />
          {push.isPending ? "Pushing…" : "Push test image"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Uploads a tiny image (one empty layer) with InitiateLayerUpload, UploadLayerPart,
        CompleteLayerUpload and PutImage: no Docker needed. Pushing a tag again moves it to the new
        image.
      </p>
      {push.isError && <FieldError>{errorMessage(push.error)}</FieldError>}
    </form>
  )
}
