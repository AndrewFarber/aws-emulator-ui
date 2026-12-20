import { useNavigate } from "@tanstack/react-router"
import { SquareFunctionIcon } from "lucide-react"

import { useCfFunctions, useDeleteCfFunction } from "@/api/cloudfront-functions/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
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
import { FunctionStatusBadge } from "./labels"

/** Every CloudFront function on the instance; create one, open one, or delete one. */
export function CloudFrontFunctionsPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openFunction = (name: string) =>
    navigate({ to: "/cloudfront/functions/$name", params: { name } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="cf-functions-title">
      <PageBreadcrumb crumbs={[{ label: "CloudFront" }, { label: "Functions" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="cf-functions-title" className="font-heading text-lg font-medium">
          CloudFront Functions
        </h1>
        {instance && <CreateFunctionDialog instance={instance} onCreated={openFunction} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <FunctionTable instance={instance} onOpen={openFunction} />}
    </section>
  )
}

function FunctionTable({ instance, onOpen }: { instance: string; onOpen: (name: string) => void }) {
  const functions = useCfFunctions(instance)
  const deleteFunction = useDeleteCfFunction(instance)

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
            Create one here, then test it with a viewer request or response.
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
          <TableHead>Stages</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Last modified</TableHead>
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
            <TableCell className="font-mono text-xs">{fn.runtime}</TableCell>
            <TableCell>
              <div className="flex flex-wrap gap-1">
                {fn.stages.map((stage) => (
                  <Badge key={stage} variant="secondary">
                    {stage}
                  </Badge>
                ))}
              </div>
            </TableCell>
            <TableCell>
              <FunctionStatusBadge status={fn.status} />
            </TableCell>
            <TableCell className="text-muted-foreground">
              {fn.lastModified ? formatDate(fn.lastModified) : "—"}
            </TableCell>
            <TableCell>
              <ConfirmDelete
                what={`function "${fn.name}"`}
                description="Both stages are deleted. CloudFront refuses while a distribution uses the function."
                onConfirm={() => deleteFunction.mutateAsync(fn.name)}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
