import { FileKeyIcon, FolderIcon, RefreshCwIcon, Trash2Icon } from "lucide-react"
import { useState } from "react"
import type { ParameterSummary } from "@/api/ssm/client"
import { useDeleteParameters, useParameterValues } from "@/api/ssm/queries"
import type { RegionParams } from "@/api/types"
import { ConfirmButton } from "@/components/confirm-button"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { errorMessage, formatDate } from "@/lib/format"
import { baseName, namesUnder, type PathCount } from "./paths"
import { parameterCount } from "./values"

/**
 * One level of the hierarchy (the paths under it, then its parameters) or a
 * search's matches, with their current values (a SecureString's hidden), to
 * open, tick and delete.
 */
export function ParameterList({
  where,
  path,
  paths,
  parameters,
  allNames,
  selected,
  refreshing,
  onRefresh,
  onOpenPath,
  onSelect,
  onDeleted,
}: {
  where: RegionParams
  /** The open path; names show relative to it. A search passes the root, so they show whole. */
  path: string
  paths: PathCount[]
  parameters: ParameterSummary[]
  /** Every name the instance holds, to find what a ticked path holds. */
  allNames: string[]
  selected: string | undefined
  refreshing: boolean
  onRefresh: () => void
  onOpenPath: (path: string) => void
  onSelect: (name: string) => void
  onDeleted: (deleted: string[]) => void
}) {
  const values = useParameterValues(
    where,
    parameters.map((p) => p.name),
  )
  const remove = useDeleteParameters(where)
  // Ticked paths (ending in "/") and parameter names.
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const all = [...paths.map((p) => p.path), ...parameters.map((p) => p.name)]

  const toggle = (key: string, on: boolean) => {
    const next = new Set(picked)
    if (on) next.add(key)
    else next.delete(key)
    setPicked(next)
  }

  // Every name a ticked row stands for: a ticked path holds everything under it.
  const pickedNames = [
    ...new Set(
      [...picked].flatMap((key) => (key.endsWith("/") ? namesUnder(allNames, key) : [key])),
    ),
  ]

  async function deletePicked() {
    const outcome = await remove.mutateAsync(pickedNames)
    setPicked(new Set())
    onDeleted(outcome.deleted)
    if (outcome.invalid.length > 0) {
      throw new Error(`SSM couldn't delete ${outcome.invalid.join(", ")}`)
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-h-8 items-center gap-2">
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Refresh"
          disabled={refreshing}
          onClick={onRefresh}
        >
          <RefreshCwIcon className={refreshing ? "animate-spin" : undefined} />
        </Button>
        {pickedNames.length > 0 && (
          <ConfirmButton
            trigger={<Button variant="destructive" size="sm" />}
            title={`Delete ${parameterCount(pickedNames.length)}?`}
            description="Every ticked parameter, and every parameter at every level under each ticked path, with every version. This can't be undone."
            confirmLabel="Delete"
            agentConfirm={`Permanently deletes ${parameterCount(pickedNames.length)}`}
            done={`Deleted ${parameterCount(pickedNames.length)}`}
            failed="Couldn't delete them all"
            onConfirm={deletePicked}
          >
            <Trash2Icon data-icon="inline-start" />
            Delete {parameterCount(pickedNames.length)}
          </ConfirmButton>
        )}
      </div>
      <Table aria-label="Parameters">
        <TableHeader>
          <TableRow>
            <TableHead className="w-8">
              <Checkbox
                aria-label="Tick all"
                checked={
                  picked.size === 0 ? false : picked.size === all.length ? true : "indeterminate"
                }
                onCheckedChange={(on) => setPicked(new Set(on === true ? all : []))}
              />
            </TableHead>
            <TableHead>Name</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Value</TableHead>
            <TableHead className="text-right">Version</TableHead>
            <TableHead>Last modified</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {paths.map((p) => (
            <TableRow key={p.path}>
              <TableCell>
                <Checkbox
                  aria-label={`Tick ${p.path}`}
                  checked={picked.has(p.path)}
                  onCheckedChange={(on) => toggle(p.path, on === true)}
                />
              </TableCell>
              <TableCell className="max-w-64">
                <Button
                  variant="link"
                  className="h-auto max-w-full px-0"
                  onClick={() => onOpenPath(p.path)}
                >
                  <FolderIcon data-icon="inline-start" />
                  <span className="truncate">{baseName(p.path, path)}</span>
                </Button>
              </TableCell>
              <TableCell colSpan={4} className="text-muted-foreground">
                {parameterCount(p.count)}
              </TableCell>
            </TableRow>
          ))}
          {parameters.map((p) => (
            <TableRow key={p.name} data-state={p.name === selected ? "selected" : undefined}>
              <TableCell>
                <Checkbox
                  aria-label={`Tick ${p.name}`}
                  checked={picked.has(p.name)}
                  onCheckedChange={(on) => toggle(p.name, on === true)}
                />
              </TableCell>
              <TableCell className="max-w-64">
                <Button
                  variant="link"
                  className="h-auto max-w-full px-0 text-foreground"
                  aria-current={p.name === selected || undefined}
                  aria-label={p.name}
                  onClick={() => onSelect(p.name)}
                >
                  <FileKeyIcon data-icon="inline-start" className="text-muted-foreground" />
                  <span className="truncate">{baseName(p.name, path)}</span>
                </Button>
              </TableCell>
              <TableCell>{p.type}</TableCell>
              <TableCell className="max-w-48 truncate font-mono text-xs">
                {p.type === "SecureString" ? (
                  <span className="font-sans text-muted-foreground">Hidden</span>
                ) : (
                  <span title={values.data?.[p.name]}>{values.data?.[p.name]}</span>
                )}
              </TableCell>
              <TableCell className="text-right tabular-nums">{p.version}</TableCell>
              <TableCell className="text-muted-foreground">{formatDate(p.modified)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {values.isError && (
        <p className="text-xs text-destructive">
          Couldn't read the values: {errorMessage(values.error)}
        </p>
      )}
    </div>
  )
}
