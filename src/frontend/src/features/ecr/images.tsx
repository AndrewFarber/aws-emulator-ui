import {
  ChevronDownIcon,
  ChevronRightIcon,
  PackageIcon,
  TagIcon,
  UploadIcon,
  XIcon,
} from "lucide-react"
import { Fragment, useState } from "react"

import type { EcrImage } from "@/api/ecr/client"
import {
  useAddEcrTag,
  useDeleteEcrImage,
  useDeleteEcrImages,
  useEcrImages,
  useEcrManifest,
  usePushEcrTestImage,
  useRemoveEcrTag,
} from "@/api/ecr/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { ConfirmDelete } from "@/components/confirm-delete"
import { CopyButton } from "@/components/copy-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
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
import { imageRefs, imageShown, manifestSummary, type TagFilter, tagProblem } from "./image-refs"

/** How many hex characters of a digest the table shows. */
const shortDigestLength = 12

/** A digest shortened for the table: sha256:0123456789ab… */
function shortDigest(digest: string): string {
  const [algorithm, hex] = digest.split(":")
  if (!hex) return digest
  return `${algorithm}:${hex.slice(0, shortDigestLength)}…`
}

const tagFilters: { value: TagFilter; label: string }[] = [
  { value: "all", label: "All images" },
  { value: "tagged", label: "Tagged" },
  { value: "untagged", label: "Untagged" },
]

/**
 * A repository's images: filter, open one's manifest, copy its references,
 * add or remove a tag, delete one or several (or every untagged one), or
 * push a test image.
 */
export function Images({
  instance,
  repository,
  uri,
}: {
  instance: string
  repository: string
  uri: string
}) {
  const images = useEcrImages(instance, repository)

  let body: React.ReactNode
  if (images.isPending) {
    body = <Skeleton className="h-16" />
  } else if (images.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t list images</AlertTitle>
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
    body = <ImageTable instance={instance} repository={repository} uri={uri} images={images.data} />
  }

  return (
    <section aria-labelledby="images-title" className="flex flex-col gap-3">
      <h2 id="images-title" className="sr-only">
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
  uri,
  images,
}: {
  instance: string
  repository: string
  uri: string
  images: EcrImage[]
}) {
  const remove = useDeleteEcrImage(instance, repository)
  const removeSeveral = useDeleteEcrImages(instance, repository)
  const [filter, setFilter] = useState<TagFilter>("all")
  const [picked, setPicked] = useState<string[]>([])
  const [opened, setOpened] = useState<string>()
  // The scan column only appears once some image has been scanned.
  const scanned = images.some((image) => image.scanStatus !== undefined)
  const shown = images.filter((image) => imageShown(image.tags, filter))
  const untagged = images.filter((image) => image.tags.length === 0)
  const chosen = images.filter((image) => picked.includes(image.digest))
  const columns = scanned ? 7 : 6

  async function deleteAll(digests: string[]) {
    await removeSeveral.mutateAsync(digests)
    setPicked([])
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={filter}
          onValueChange={(next) => setFilter((next as TagFilter | null) ?? "all")}
        >
          <SelectTrigger aria-label="Show images" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {tagFilters.map((f) => (
              <SelectItem key={f.value} value={f.value} label={f.label}>
                {f.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="ml-auto flex flex-wrap gap-2">
          {untagged.length > 0 && (
            <ConfirmButton
              trigger={<Button variant="outline" />}
              title={`Delete ${untagged.length} untagged images?`}
              description="Images no tag points at. This can't be undone."
              confirmLabel="Delete"
              agentConfirm={`Deletes ${untagged.length} untagged images of ${repository}`}
              done={`Deleted ${untagged.length} untagged images`}
              failed="Couldn't delete every untagged image"
              onConfirm={() => deleteAll(untagged.map((image) => image.digest))}
            >
              Delete untagged
            </ConfirmButton>
          )}
          {chosen.length > 0 && (
            <ConfirmButton
              trigger={<Button variant="outline" />}
              title={`Delete ${chosen.length} images?`}
              description="Every tag on them goes with them. This can't be undone."
              confirmLabel="Delete"
              agentConfirm={`Deletes ${chosen.length} images of ${repository}`}
              done={`Deleted ${chosen.length} images`}
              failed="Couldn't delete every image"
              onConfirm={() => deleteAll(chosen.map((image) => image.digest))}
            >
              Delete selected
            </ConfirmButton>
          )}
        </div>
      </div>
      <Table aria-label="Images">
        <TableHeader>
          <TableRow>
            <TableHead className="w-16">
              <span className="sr-only">Pick and open</span>
            </TableHead>
            <TableHead>Tags</TableHead>
            <TableHead>Digest</TableHead>
            <TableHead>Size</TableHead>
            <TableHead>Pushed</TableHead>
            {scanned && <TableHead>Scan</TableHead>}
            <TableHead className="w-28">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((image) => {
            const isOpen = opened === image.digest
            const refs = imageRefs(uri, image.tags[0], image.digest)
            return (
              <Fragment key={image.digest}>
                <TableRow>
                  <TableCell>
                    <div className="flex items-center gap-1">
                      <Checkbox
                        aria-label={`Pick image ${shortDigest(image.digest)}`}
                        checked={picked.includes(image.digest)}
                        onCheckedChange={(on) =>
                          setPicked((list) =>
                            on === true
                              ? [...list, image.digest]
                              : list.filter((d) => d !== image.digest),
                          )
                        }
                      />
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-expanded={isOpen}
                        aria-label={`${isOpen ? "Hide" : "Show"} image ${shortDigest(image.digest)}`}
                        onClick={() => setOpened(isOpen ? undefined : image.digest)}
                      >
                        {isOpen ? <ChevronDownIcon /> : <ChevronRightIcon />}
                      </Button>
                    </div>
                  </TableCell>
                  <TableCell>
                    <ImageTags instance={instance} repository={repository} image={image} />
                  </TableCell>
                  <TableCell>
                    {/* The full digest shows on hover, and is what a screen reader reads. */}
                    <span className="inline-flex items-center gap-1">
                      <code className="font-mono text-xs" title={image.digest}>
                        <span aria-hidden="true">{shortDigest(image.digest)}</span>
                        <span className="sr-only">{image.digest}</span>
                      </code>
                      <CopyButton
                        text={image.digest}
                        what={`digest ${shortDigest(image.digest)}`}
                      />
                    </span>
                  </TableCell>
                  <TableCell>{formatFileSize(image.sizeBytes)}</TableCell>
                  <TableCell>{formatDate(image.pushedAt)}</TableCell>
                  {scanned && <TableCell>{image.scanStatus ?? "—"}</TableCell>}
                  <TableCell>
                    <div className="flex justify-end">
                      <AddTagDialog
                        instance={instance}
                        repository={repository}
                        digest={image.digest}
                      />
                      <ConfirmDelete
                        what={`image ${shortDigest(image.digest)}`}
                        description={
                          image.tags.length > 0
                            ? `Its tags (${image.tags.join(", ")}) go with it. This can't be undone.`
                            : "This can't be undone."
                        }
                        onConfirm={() => remove.mutateAsync(image.digest)}
                      />
                    </div>
                  </TableCell>
                </TableRow>
                {isOpen && (
                  <TableRow>
                    <TableCell colSpan={columns} className="bg-muted/30 whitespace-normal">
                      <ImageDetails
                        instance={instance}
                        repository={repository}
                        digest={image.digest}
                        refs={refs}
                      />
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            )
          })}
        </TableBody>
      </Table>
    </>
  )
}

/** An image's tags, each with a remove button: the image stays when its tag goes. */
function ImageTags({
  instance,
  repository,
  image,
}: {
  instance: string
  repository: string
  image: EcrImage
}) {
  const removeTag = useRemoveEcrTag(instance, repository)
  async function onRemove(tag: string) {
    try {
      await removeTag.mutateAsync(tag)
    } catch (err) {
      toast.error(`Couldn't remove tag ${tag}`, { description: errorMessage(err) })
      return
    }
    toast.success(`Removed tag ${tag}; the image stays`)
  }
  return (
    <div className="flex flex-wrap gap-1">
      {image.tags.length === 0 && <span className="text-muted-foreground">untagged</span>}
      {image.tags.map((tag) => (
        <Badge key={tag} variant="secondary" className="gap-1 pr-1">
          {tag}
          <button
            type="button"
            aria-label={`Remove tag ${tag}`}
            className="rounded-sm hover:bg-muted"
            disabled={removeTag.isPending}
            onClick={() => void onRemove(tag)}
          >
            <XIcon className="size-3" />
          </button>
        </Badge>
      ))}
    </div>
  )
}

/** Adds a tag to an image without Docker: its manifest put again under the tag. */
function AddTagDialog({
  instance,
  repository,
  digest,
}: {
  instance: string
  repository: string
  digest: string
}) {
  const [open, setOpen] = useState(false)
  const [tag, setTag] = useState("")
  const add = useAddEcrTag(instance, repository)
  const problem = tag === "" ? undefined : tagProblem(tag)

  function onOpenChange(next: boolean) {
    if (!next && add.isPending) return
    setOpen(next)
    if (!next) {
      setTag("")
      add.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await add.mutateAsync({ digest, tag })
    } catch {
      return // shown under the form
    }
    toast.success(`Tagged the image ${tag}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Add a tag to image ${shortDigest(digest)}`}
          />
        }
      >
        <TagIcon />
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Add a tag</DialogTitle>
            <DialogDescription>
              To image {shortDigest(digest)}. In a mutable repository, a tag another image has moves
              here.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={problem ? true : undefined}>
            <FieldLabel htmlFor="ecr-new-tag">Tag</FieldLabel>
            <Input
              id="ecr-new-tag"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              value={tag}
              onValueChange={(next) => setTag(next)}
              aria-invalid={problem ? true : undefined}
            />
            {problem && <FieldDescription>{problem}</FieldDescription>}
          </Field>
          {add.isError && <FieldError>{errorMessage(add.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={tag === "" || problem !== undefined || add.isPending}>
              {add.isPending ? "Adding…" : "Add tag"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** An opened image: references to copy, and what its manifest holds. */
function ImageDetails({
  instance,
  repository,
  digest,
  refs,
}: {
  instance: string
  repository: string
  digest: string
  refs: ReturnType<typeof imageRefs>
}) {
  const manifest = useEcrManifest(instance, repository, digest)
  const summary = manifest.data
    ? manifestSummary(manifest.data.text, manifest.data.mediaType)
    : undefined
  const lines = [
    { label: "By tag", value: refs.byTag },
    { label: "By digest", value: refs.byDigest },
    { label: "Pull by tag", value: refs.pullByTag },
    { label: "Pull by digest", value: refs.pullByDigest },
  ].filter((line): line is { label: string; value: string } => line.value !== undefined)
  return (
    <div className="flex flex-col gap-3 py-1 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        {lines.map((line) => (
          <div key={line.label} className="contents">
            <dt className="text-muted-foreground">{line.label}</dt>
            <dd className="flex min-w-0 items-center gap-1">
              <code className="font-mono text-xs break-all">{line.value}</code>
              <CopyButton text={line.value} what={`${line.label.toLowerCase()} reference`} />
            </dd>
          </div>
        ))}
      </dl>
      {manifest.isPending && <Skeleton className="h-10" />}
      {manifest.isError && <p className="text-destructive">{errorMessage(manifest.error)}</p>}
      {summary && (
        <div className="flex flex-col gap-1">
          <p>
            <span className="text-muted-foreground">Manifest: </span>
            <span className="font-mono text-xs">{summary.mediaType}</span>
          </p>
          {summary.config && (
            <p>
              <span className="text-muted-foreground">Config: </span>
              <span className="font-mono text-xs">
                {shortDigest(summary.config.digest)} ({formatFileSize(summary.config.size)})
              </span>
            </p>
          )}
          {summary.platforms.length > 0 && (
            <p>
              <span className="text-muted-foreground">Platforms: </span>
              {summary.platforms.join(", ")}
            </p>
          )}
          {summary.layers.length > 0 && (
            <ul aria-label="Layers" className="font-mono text-xs">
              {summary.layers.map((layer, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a layer may repeat; its place is its identity
                <li key={index}>
                  {index + 1}. {shortDigest(layer.digest)} · {formatFileSize(layer.size)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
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
