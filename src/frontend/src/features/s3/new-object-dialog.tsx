import { FilePlusIcon, FolderPlusIcon } from "lucide-react"
import { useState } from "react"
import { contentTypeFor, keyProblem } from "@/api/s3/objects"
import { usePutText } from "@/api/s3/queries"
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
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** Creates an object from typed text, under the current prefix: test data, a fixture. */
export function NewObjectDialog(props: {
  where: RegionParams
  bucket: string
  prefix: string
  onCreated: (key: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [text, setText] = useState("")
  const put = usePutText(props.where, props.bucket)
  const key = props.prefix + name.trim()
  const problem = name.trim() === "" ? "Enter a name." : keyProblem(key)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setText("")
      put.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await put.mutateAsync({ key, text, contentType: contentTypeFor(key) })
    } catch {
      return // shown below
    }
    toast.success(`Created s3://${props.bucket}/${key}`)
    onOpenChange(false)
    props.onCreated(key)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <FilePlusIcon data-icon="inline-start" />
        New object
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>New object</DialogTitle>
            <DialogDescription>
              Typed text, in s3://{props.bucket}/{props.prefix}
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="object-name">Name</FieldLabel>
            <Input
              id="object-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              placeholder="order.json"
              value={name}
              onValueChange={(value) => setName(value)}
            />
            <FieldDescription>
              Its content type follows the name: {contentTypeFor(key)}. Slashes make folders.
            </FieldDescription>
          </Field>
          <Field data-invalid={put.isError || undefined}>
            <FieldLabel htmlFor="object-body">Body</FieldLabel>
            <Textarea
              id="object-body"
              className="min-h-48 font-mono text-xs"
              spellCheck={false}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {put.isError && <FieldError>{errorMessage(put.error)}</FieldError>}
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={problem !== undefined || put.isPending}>
              {put.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Creates a folder as AWS's console does: an empty object whose key ends in "/". */
export function NewFolderDialog(props: {
  where: RegionParams
  bucket: string
  prefix: string
  onCreated: (prefix: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const put = usePutText(props.where, props.bucket)
  const folder = `${props.prefix}${name.trim().replace(/\/+$/, "")}/`
  const problem = name.trim().replace(/\/+$/, "") === "" ? "Enter a name." : keyProblem(folder)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      put.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await put.mutateAsync({ key: folder, text: "" })
    } catch {
      return // shown below
    }
    toast.success(`Created the folder ${folder}`)
    onOpenChange(false)
    props.onCreated(folder)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <FolderPlusIcon data-icon="inline-start" />
        New folder
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>New folder</DialogTitle>
            <DialogDescription>
              In s3://{props.bucket}/{props.prefix}. S3 has no folders: this is an empty object
              named {folder}, as AWS's console makes them.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={put.isError || undefined}>
            <FieldLabel htmlFor="folder-name">Name</FieldLabel>
            <Input
              id="folder-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              value={name}
              onValueChange={(value) => setName(value)}
            />
            {put.isError && <FieldError>{errorMessage(put.error)}</FieldError>}
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={problem !== undefined || put.isPending}>
              {put.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
