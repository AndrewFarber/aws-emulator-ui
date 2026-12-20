import { useNavigate } from "@tanstack/react-router"
import { useState } from "react"

import {
  useResourceTypeCoverage,
  useStackResources,
  useStackTemplate,
} from "@/api/cloudformation/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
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
import { errorMessage } from "@/lib/format"
import { coverageOf, ResourceTypeCoverageBadge, StackStatusBadge } from "./labels"
import { resourcePages } from "./resource-pages"
import { constructPaths, resourceMatches } from "./stack-data"

/**
 * A stack's resources, each with its type's coverage; a physical ID opens the
 * resource's own page when the app has one.
 */
export function StackResources({
  instance,
  stack,
  status,
}: {
  instance: string
  stack: string
  status: string
}) {
  const navigate = useNavigate()
  const resources = useStackResources(instance, stack, status)
  const coverage = useResourceTypeCoverage(instance)
  const template = useStackTemplate(instance, stack)
  const [filter, setFilter] = useState("")
  const paths = constructPaths(template.data?.original ?? "")

  if (resources.isPending) {
    return <Skeleton className="h-24" />
  }
  if (resources.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list resources</AlertTitle>
        <AlertDescription>{errorMessage(resources.error)}</AlertDescription>
      </Alert>
    )
  }
  if (resources.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyTitle>No stack resources</EmptyTitle>
          <EmptyDescription>The stack manages no stack resources (yet).</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  const shown = resources.data.filter((r) => resourceMatches(r, paths[r.logicalId], filter))
  return (
    <div className="flex flex-col gap-3">
      <Input
        aria-label="Filter stack resources"
        type="search"
        className="max-w-xs"
        placeholder="Logical ID, construct path, type…"
        value={filter}
        onValueChange={(next) => setFilter(next)}
      />
      <Table aria-label="Stack resources">
        <TableHeader>
          <TableRow>
            <TableHead>Logical ID</TableHead>
            <TableHead>Physical ID</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Coverage</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((r) => {
            const openPage = resourcePages[r.type]
            const linked =
              openPage !== undefined && r.physicalId !== "" && !r.status.startsWith("DELETE_")
            return (
              <TableRow key={r.logicalId}>
                <TableCell>
                  <div>{r.logicalId}</div>
                  {paths[r.logicalId] && (
                    <div className="font-mono text-xs break-all text-muted-foreground">
                      {paths[r.logicalId]}
                    </div>
                  )}
                </TableCell>
                <TableCell className="max-w-sm truncate font-mono text-xs">
                  {linked ? (
                    <Button
                      variant="link"
                      className="h-auto px-0 font-mono text-xs"
                      onClick={() => openPage(navigate, r.physicalId)}
                    >
                      {r.physicalId}
                    </Button>
                  ) : (
                    r.physicalId || "—"
                  )}
                </TableCell>
                <TableCell className="font-mono text-xs">{r.type}</TableCell>
                <TableCell>
                  <ResourceTypeCoverageBadge coverage={coverageOf(r.type, coverage.data)} />
                </TableCell>
                <TableCell>
                  <div className="flex flex-col gap-1">
                    <StackStatusBadge status={r.status} />
                    {r.reason && (
                      <span className="max-w-md text-xs whitespace-normal break-words text-muted-foreground">
                        {r.reason}
                      </span>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
      {shown.length === 0 && (
        <p className="text-sm text-muted-foreground">No stack resource matches “{filter}”.</p>
      )}
    </div>
  )
}
