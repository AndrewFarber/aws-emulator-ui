import { PlusIcon } from "lucide-react"
import { useState } from "react"

import {
  useCreateDistributionInvalidation,
  useDistributionInvalidations,
} from "@/api/cloudfront/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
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
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage, formatDate } from "@/lib/format"

/** The paths typed one per line, without blank lines. */
function parsePaths(text: string): string[] {
  const lines = text.split("\n").map((line) => line.trim())
  return lines.filter((line) => line !== "")
}

/** A distribution's invalidations, newest first, with create. */
export function InvalidationsSection({ instance, id }: { instance: string; id: string }) {
  const invalidations = useDistributionInvalidations(instance, id)

  let body: React.ReactNode
  if (invalidations.isPending) {
    body = <Skeleton className="h-8" />
  } else if (invalidations.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list invalidations</AlertTitle>
        <AlertDescription>{errorMessage(invalidations.error)}</AlertDescription>
      </Alert>
    )
  } else if (invalidations.data.length === 0) {
    body = <p className="text-sm text-muted-foreground">No invalidations yet.</p>
  } else {
    body = (
      <Table aria-label="Invalidations">
        <TableHeader>
          <TableRow>
            <TableHead>Invalidation ID</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Created</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {invalidations.data.map((invalidation) => (
            <TableRow key={invalidation.id}>
              <TableCell className="font-mono text-xs">{invalidation.id}</TableCell>
              <TableCell>
                <Badge variant={invalidation.status === "Completed" ? "secondary" : "outline"}>
                  {invalidation.status}
                </Badge>
              </TableCell>
              <TableCell className="text-muted-foreground">
                {formatDate(invalidation.created)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <section aria-labelledby="invalidations-title" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id="invalidations-title" className="font-heading font-medium">
          Invalidations
        </h2>
        <div className="flex gap-2">
          <InvalidateEverything instance={instance} id={id} />
          <CreateInvalidationDialog instance={instance} id={id} />
        </div>
      </div>
      {body}
    </section>
  )
}

/** Removes objects from the distribution's edge caches, so the next request fetches them again. */
function CreateInvalidationDialog({ instance, id }: { instance: string; id: string }) {
  const [open, setOpen] = useState(false)
  const [paths, setPaths] = useState("/*")
  const create = useCreateDistributionInvalidation(instance, id)

  function onOpenChange(next: boolean) {
    if (!next && create.isPending) return
    setOpen(next)
    if (!next) {
      setPaths("/*")
      create.reset()
    }
  }

  const pathList = parsePaths(paths)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await create.mutateAsync(pathList)
    } catch {
      return // shown under the form
    }
    toast.success(`Created an invalidation for ${pathList.join(", ")}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <PlusIcon data-icon="inline-start" />
        Create invalidation
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create an invalidation</DialogTitle>
            <DialogDescription>
              The edge caches drop the objects these paths match; the next request for each fetches
              it from the origin again.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="invalidation-paths">Paths</FieldLabel>
            <Textarea
              id="invalidation-paths"
              spellCheck={false}
              className="min-h-20 font-mono text-xs"
              value={paths}
              onChange={(e) => setPaths(e.target.value)}
            />
            <FieldDescription>
              One per line, each starting with /. A * at the end matches everything under it.
            </FieldDescription>
          </Field>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={pathList.length === 0 || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Invalidates every path (/*) in one click: the usual reset after changing an origin's files. */
function InvalidateEverything({ instance, id }: { instance: string; id: string }) {
  const create = useCreateDistributionInvalidation(instance, id)
  async function onClick() {
    try {
      await create.mutateAsync(["/*"])
    } catch (err) {
      toast.error("Couldn't invalidate", { description: errorMessage(err) })
      return
    }
    toast.success("Invalidating every path (/*)")
  }
  return (
    <Button variant="outline" disabled={create.isPending} onClick={() => void onClick()}>
      Invalidate everything
    </Button>
  )
}
