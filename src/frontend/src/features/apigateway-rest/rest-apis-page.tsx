import { useNavigate } from "@tanstack/react-router"
import { FileUpIcon, NetworkIcon } from "lucide-react"
import { useState } from "react"

import { useDeleteRestApi, useImportRestApi, useRestApis } from "@/api/apigateway-rest/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { FieldError } from "@/components/ui/field"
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
import { starterOpenApi } from "./rest-api-tabs"

export function RestApisPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const open = (api: string) => navigate({ to: "/apigateway-rest/apis/$api", params: { api } })
  return (
    <section className="flex flex-col gap-4" aria-labelledby="rest-apis-title">
      <PageBreadcrumb crumbs={[{ label: "API Gateway REST" }, { label: "REST APIs" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="rest-apis-title" className="font-heading text-lg font-medium">
          REST APIs
        </h1>
        {instance && <ImportDialog instance={instance} onImported={open} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <ApiList instance={instance} onOpen={open} />}
    </section>
  )
}

function ApiList({ instance, onOpen }: { instance: string; onOpen: (id: string) => void }) {
  const apis = useRestApis(instance)
  const remove = useDeleteRestApi(instance)
  if (apis.isPending) return <Skeleton className="h-16" />
  if (apis.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t list REST APIs</AlertTitle>
        <AlertDescription>{errorMessage(apis.error)}</AlertDescription>
      </Alert>
    )
  }
  if (apis.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <NetworkIcon />
          </EmptyMedia>
          <EmptyTitle>No REST APIs yet</EmptyTitle>
          <EmptyDescription>
            Import an OpenAPI file, or deploy a stack that has one.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table aria-label="REST APIs">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>ID</TableHead>
          <TableHead>Endpoint</TableHead>
          <TableHead>Created</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {apis.data.map((a) => (
          <TableRow key={a.id}>
            <TableCell>
              <Button variant="link" className="h-auto px-0" onClick={() => onOpen(a.id)}>
                {a.name}
              </Button>
            </TableCell>
            <TableCell className="font-mono text-xs">
              <span className="flex items-center gap-1">
                {a.id}
                <CopyButton text={a.id} what={`ID of ${a.name}`} />
              </span>
            </TableCell>
            <TableCell className="text-sm">{a.endpointTypes.join(", ") || "EDGE"}</TableCell>
            <TableCell className="text-sm">{a.created ? formatDate(a.created) : "—"}</TableCell>
            <TableCell>
              <ConfirmDelete
                what={`REST API "${a.name}"`}
                description="Its resources, methods, deployments and stages go with it."
                onConfirm={() => remove.mutateAsync(a.id)}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** Creates an API from an OpenAPI 3 or Swagger 2 document, JSON or YAML. */
function ImportDialog({
  instance,
  onImported,
}: {
  instance: string
  onImported: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(starterOpenApi)
  const imported = useImportRestApi(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setText(starterOpenApi)
      imported.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let id: string
    try {
      id = await imported.mutateAsync(text)
    } catch {
      return // shown under the form
    }
    toast.success("Imported the API")
    onOpenChange(false)
    onImported(id)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <FileUpIcon data-icon="inline-start" />
        Import OpenAPI
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Import OpenAPI</DialogTitle>
            <DialogDescription>
              An OpenAPI 3 or Swagger 2 document, JSON or YAML, with API Gateway&apos;s
              x-amazon-apigateway-integration on each operation. The starter answers from a mock.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="OpenAPI document"
            spellCheck={false}
            className="min-h-96 font-mono text-xs"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {imported.isError && <FieldError>{errorMessage(imported.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={text.trim() === "" || imported.isPending}>
              {imported.isPending ? "Importing…" : "Import"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
