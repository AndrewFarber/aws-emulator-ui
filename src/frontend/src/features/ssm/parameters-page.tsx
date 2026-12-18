import { useNavigate, useSearch } from "@tanstack/react-router"
import { KeyRoundIcon } from "lucide-react"
import { useState } from "react"

import { useParameters } from "@/api/ssm/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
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
import { errorMessage, formatDate } from "@/lib/format"
import { CreateParameterDialog } from "./create-parameter-dialog"
import { ParameterPanel } from "./parameter-panel"

/** SSM Parameter Store: the parameters, and the one in ?name= beside them. */
export function ParametersPage() {
  const instance = useHealthyInstance()
  const selected = useSearch({ from: "/ssm", select: (s) => s.name })
  const navigate = useNavigate()
  // Shows one parameter beside the list, or closes the panel with undefined.
  const select = (name: string | undefined) =>
    navigate({ to: "/ssm", search: name ? { name } : {} })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="parameters-title">
      <PageBreadcrumb crumbs={[{ label: "SSM" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="parameters-title" className="font-heading text-lg font-medium">
          SSM parameters
        </h1>
        {instance && <CreateParameterDialog instance={instance} onCreated={select} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <ParameterList instance={instance} selected={selected} onSelect={select} />
          {selected && (
            // A new key per parameter, so a revealed value never carries over to the next one.
            <ParameterPanel
              key={selected}
              instance={instance}
              name={selected}
              onClose={() => select(undefined)}
            />
          )}
        </div>
      )}
    </section>
  )
}

function ParameterList({
  instance,
  selected,
  onSelect,
}: {
  instance: string
  selected: string | undefined
  onSelect: (name: string) => void
}) {
  const [prefix, setPrefix] = useState("")
  const trimmed = prefix.trim()
  const parameters = useParameters(instance, trimmed)

  let body: React.ReactNode
  if (parameters.isPending) {
    body = (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  } else if (parameters.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list parameters</AlertTitle>
        <AlertDescription>{errorMessage(parameters.error)}</AlertDescription>
      </Alert>
    )
  } else if (parameters.data.length === 0) {
    body = (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <KeyRoundIcon />
          </EmptyMedia>
          <EmptyTitle>
            {trimmed ? `No names begin with ${trimmed}` : "No parameters yet"}
          </EmptyTitle>
          <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  } else {
    body = (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Type</TableHead>
            <TableHead className="text-right">Version</TableHead>
            <TableHead>Last modified</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {parameters.data.map((p) => (
            <TableRow key={p.name} data-state={p.name === selected ? "selected" : undefined}>
              <TableCell className="max-w-64">
                <Button
                  variant="link"
                  className="h-auto max-w-full px-0"
                  aria-current={p.name === selected || undefined}
                  onClick={() => onSelect(p.name)}
                >
                  <span className="truncate">{p.name}</span>
                </Button>
              </TableCell>
              <TableCell>{p.type}</TableCell>
              <TableCell className="text-right tabular-nums">{p.version}</TableCell>
              <TableCell className="text-muted-foreground">{formatDate(p.modified)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Input
        aria-label="Name begins with"
        placeholder="Name begins with, e.g. /app/"
        autoComplete="off"
        spellCheck={false}
        value={prefix}
        onValueChange={(value) => setPrefix(value)}
      />
      {body}
    </div>
  )
}
