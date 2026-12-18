import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { useAcmTags, useAddAcmTag, useRemoveAcmTag } from "@/api/acm/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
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
import { errorMessage } from "@/lib/format"

/** A certificate's tags, with a form to add one and a button to remove each. */
export function CertificateTags({
  instance,
  id,
  arn,
}: {
  instance: string
  id: string
  arn: string
}) {
  const tags = useAcmTags(instance, id, arn)
  const removeTag = useRemoveAcmTag(instance, id, arn)

  return (
    <section aria-labelledby="tags-title" className="flex flex-col gap-3">
      <h2 id="tags-title" className="font-heading font-medium">
        Tags
      </h2>
      {tags.isPending && <Skeleton className="h-8" />}
      {tags.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't list tags</AlertTitle>
          <AlertDescription>{errorMessage(tags.error)}</AlertDescription>
        </Alert>
      )}
      {tags.isSuccess && tags.data.length === 0 && (
        <p className="text-sm text-muted-foreground">No tags.</p>
      )}
      {tags.isSuccess && tags.data.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Key</TableHead>
              <TableHead>Value</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tags.data.map((tag) => (
              <TableRow key={tag.key}>
                <TableCell className="font-mono text-xs">{tag.key}</TableCell>
                <TableCell className="font-mono text-xs">{tag.value}</TableCell>
                <TableCell>
                  <ConfirmDelete
                    what={`tag "${tag.key}"`}
                    onConfirm={() => removeTag.mutateAsync(tag.key)}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <AddTagForm instance={instance} id={id} arn={arn} />
    </section>
  )
}

/** Adds a tag, or changes the value of the tag with the same key. */
function AddTagForm({ instance, id, arn }: { instance: string; id: string; arn: string }) {
  const [key, setKey] = useState("")
  const [value, setValue] = useState("")
  const addTag = useAddAcmTag(instance, id, arn)

  const tagKey = key.trim()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await addTag.mutateAsync({ key: tagKey, value })
    } catch {
      return // shown under the form
    }
    toast.success(`Added tag "${tagKey}"`)
    setKey("")
    setValue("")
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Tag key"
          placeholder="Key"
          autoComplete="off"
          spellCheck={false}
          className="w-48"
          value={key}
          onValueChange={(next) => setKey(next)}
        />
        <Input
          aria-label="Tag value"
          placeholder="Value (optional)"
          autoComplete="off"
          spellCheck={false}
          className="w-64"
          value={value}
          onValueChange={(next) => setValue(next)}
        />
        <Button type="submit" variant="outline" disabled={tagKey === "" || addTag.isPending}>
          <PlusIcon data-icon="inline-start" />
          {addTag.isPending ? "Adding…" : "Add tag"}
        </Button>
      </div>
      {addTag.isError && <FieldError>{errorMessage(addTag.error)}</FieldError>}
    </form>
  )
}
