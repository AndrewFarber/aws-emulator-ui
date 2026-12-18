import { useNavigate } from "@tanstack/react-router"
import { SquareFunctionIcon } from "lucide-react"

import { useDeleteFunction, useFunctions } from "@/api/lambda/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { errorMessage, formatDate } from "@/lib/format"
import { CreateFunctionDialog } from "./create-function-dialog"
import { FunctionStateBadge, runtimeLabel } from "./labels"

/** Every Lambda function on the instance; create one, open one, or delete one. */
export function FunctionsPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openFunction = (fn: string) => navigate({ to: "/lambda/$fn", params: { fn } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="functions-title">
      <PageBreadcrumb crumbs={[{ label: "Lambda" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="functions-title" className="font-heading text-lg font-medium">
          Lambda functions
        </h1>
        {instance && <CreateFunctionDialog instance={instance} onCreated={openFunction} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <FunctionTable instance={instance} onOpen={openFunction} />}
    </section>
  )
}

function FunctionTable({ instance, onOpen }: { instance: string; onOpen: (fn: string) => void }) {
  const functions = useFunctions(instance)
  const deleteFunction = useDeleteFunction(instance)

  if (functions.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (functions.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list functions</AlertTitle>
        <AlertDescription>{errorMessage(functions.error)}</AlertDescription>
      </Alert>
    )
  }
  if (functions.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <SquareFunctionIcon />
          </EmptyMedia>
          <EmptyTitle>No functions yet</EmptyTitle>
          <EmptyDescription>
            Create one here with inline Python or Node.js code, or deploy a stack that has one.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Runtime</TableHead>
          <TableHead>Handler</TableHead>
          <TableHead className="text-right">Memory</TableHead>
          <TableHead className="text-right">Timeout</TableHead>
          <TableHead>Last modified</TableHead>
          <TableHead>State</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {functions.data.map((fn) => (
          <TableRow key={fn.arn}>
            <TableCell>
              <Button variant="link" className="h-auto px-0" onClick={() => onOpen(fn.name)}>
                {fn.name}
              </Button>
            </TableCell>
            <TableCell>{runtimeLabel(fn)}</TableCell>
            <TableCell className="font-mono text-xs">{fn.handler ?? "—"}</TableCell>
            <TableCell className="text-right">{fn.memory} MB</TableCell>
            <TableCell className="text-right">{fn.timeout} s</TableCell>
            <TableCell className="text-muted-foreground">
              {fn.lastModified ? formatDate(fn.lastModified) : "—"}
            </TableCell>
            <TableCell>
              <FunctionStateBadge fn={fn} />
            </TableCell>
            <TableCell>
              <ConfirmDelete
                what={`function "${fn.name}"`}
                description="Its versions and aliases are deleted with it."
                onConfirm={() => deleteFunction.mutateAsync(fn.name)}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
