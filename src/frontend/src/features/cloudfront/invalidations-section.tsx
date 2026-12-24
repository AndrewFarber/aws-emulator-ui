import { PlusIcon } from "lucide-react"
import { useState } from "react"
import {
  useCreateDistributionInvalidation,
  useDistributionInvalidations,
} from "@/api/cloudfront/queries"
import type { RegionParams } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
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
export function InvalidationsSection({ where, id }: { where: RegionParams; id: string }) {
  const invalidations = useDistributionInvalidations(where, id)

  let body: React.ReactNode
  if (invalidations.isPending) {
    body = <Skeleton className="h-8" />
  } else if (invalidations.isError) {
    body = <CallFailed error={invalidations.error}>Couldn't list invalidations</CallFailed>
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
          <InvalidateEverything where={where} id={id} />
          <CreateInvalidationDialog where={where} id={id} />
        </div>
      </div>
      {body}
    </section>
  )
}

/** Removes objects from the distribution's edge caches, so the next request fetches them again. */
function CreateInvalidationDialog({ where, id }: { where: RegionParams; id: string }) {
  const [paths, setPaths] = useState("/*")
  const create = useCreateDistributionInvalidation(where, id)

  const dialog = useFormDialog({
    mutation: create,
    onClose: () => setPaths("/*"),
    holdWhilePending: true,
  })

  const pathList = parsePaths(paths)

  async function save() {
    await create.mutateAsync(pathList)
    toast.success(`Created an invalidation for ${pathList.join(", ")}`)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Create invalidation
        </>
      }
      triggerRender={<Button variant="outline" />}
      title="Create an invalidation"
      description={
        <>
          The edge caches drop the objects these paths match; the next request for each fetches it
          from the origin again.
        </>
      }
      mutation={create}
      onSubmit={save}
      submitLabel="Create"
      pendingLabel="Creating…"
      disabled={pathList.length === 0}
    >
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
    </FormDialog>
  )
}

/** Invalidates every path (/*) in one click: the usual reset after changing an origin's files. */
function InvalidateEverything({ where, id }: { where: RegionParams; id: string }) {
  const create = useCreateDistributionInvalidation(where, id)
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
