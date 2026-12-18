import { useNavigate } from "@tanstack/react-router"
import { LayersIcon } from "lucide-react"
import { useState } from "react"

import type { StackSummary } from "@/api/cloudformation/client"
import { useStacks } from "@/api/cloudformation/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { errorMessage, formatDate } from "@/lib/format"
import { CreateStackDialog } from "./create-stack-dialog"
import { DeleteStackButton } from "./delete-stack-button"
import { StackStatusBadge } from "./labels"

/** How a stack's page addresses it: a deleted one by its ID, since its name may be reused. */
function stackAddress(stack: StackSummary): string {
  return stack.status === "DELETE_COMPLETE" ? stack.id : stack.name
}

/** Every CloudFormation stack on the instance; create one, open one, or delete one. */
export function StacksPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openStack = (stack: string) =>
    navigate({ to: "/cloudformation/stacks/$stack", params: { stack } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="stacks-title">
      <PageBreadcrumb crumbs={[{ label: "CloudFormation" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="stacks-title" className="font-heading text-lg font-medium">
          Stacks
        </h1>
        {instance && <CreateStackDialog instance={instance} onCreated={openStack} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <StackTable instance={instance} onOpen={openStack} />}
    </section>
  )
}

function StackTable({ instance, onOpen }: { instance: string; onOpen: (stack: string) => void }) {
  const stacks = useStacks(instance)
  const [showDeleted, setShowDeleted] = useState(false)

  if (stacks.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (stacks.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list stacks</AlertTitle>
        <AlertDescription>{errorMessage(stacks.error)}</AlertDescription>
      </Alert>
    )
  }
  const shown = stacks.data.filter((s) => showDeleted || s.status !== "DELETE_COMPLETE")
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3 text-sm">
        <Switch
          aria-label="Show deleted stacks"
          checked={showDeleted}
          onCheckedChange={setShowDeleted}
        />
        <span>Show deleted stacks</span>
      </div>
      {shown.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <LayersIcon />
            </EmptyMedia>
            <EmptyTitle>No stacks yet</EmptyTitle>
            <EmptyDescription>
              Create one here from a template, or deploy one with the CDK through this instance.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Created</TableHead>
              <TableHead>Updated</TableHead>
              <TableHead>Description</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((stack) => (
              <TableRow key={stack.id}>
                <TableCell>
                  <Button
                    variant="link"
                    className="h-auto px-0"
                    onClick={() => onOpen(stackAddress(stack))}
                  >
                    {stack.name}
                  </Button>
                </TableCell>
                <TableCell>
                  <StackStatusBadge status={stack.status} />
                </TableCell>
                <TableCell className="text-muted-foreground">{formatDate(stack.created)}</TableCell>
                <TableCell className="text-muted-foreground">
                  {stack.updated ? formatDate(stack.updated) : "—"}
                </TableCell>
                <TableCell className="max-w-80 truncate text-muted-foreground">
                  {stack.description ?? "—"}
                </TableCell>
                <TableCell>
                  {stack.status !== "DELETE_COMPLETE" && (
                    <DeleteStackButton instance={instance} stack={stack} compact />
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}
