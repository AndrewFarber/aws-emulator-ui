import { useNavigate, useSearch } from "@tanstack/react-router"
import { FolderOpenIcon, KeyRoundIcon, SearchIcon } from "lucide-react"
import { useState } from "react"

import type { ParameterSummary } from "@/api/ssm/client"
import { useParameters } from "@/api/ssm/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { type Crumb, PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage } from "@/lib/format"
import { CreateParameterDialog } from "./create-parameter-dialog"
import { DeletePathDialog } from "./delete-path-dialog"
import { ParameterList } from "./parameter-list"
import { ParameterPanel } from "./parameter-panel"
import { PasteParametersDialog } from "./paste-parameters-dialog"
import { levelOf, namesUnder, normalizePath, pathSteps, rootPath, searchNames } from "./paths"
import { ReadPathDialog } from "./read-path-dialog"

/**
 * SSM Parameter Store, browsed by path: the path in ?path= (the root when
 * unset), its paths and parameters, and the parameter in ?name= beside them.
 */
export function ParametersPage() {
  const instance = useHealthyInstance()
  const search = useSearch({ from: "/ssm" })
  const path = normalizePath(search.path ?? "")
  const selected = search.name
  const navigate = useNavigate()
  // Another path ("/" is the root); the panel closes.
  const openPath = (next: string) =>
    navigate({ to: "/ssm", search: next === rootPath ? {} : { path: next } })
  // Shows one parameter beside the list, or closes the panel with undefined.
  const select = (name: string | undefined) =>
    navigate({
      to: "/ssm",
      search: {
        ...(path === rootPath ? {} : { path }),
        ...(name ? { name } : {}),
      },
    })

  // SSM › each path down to this one. The last step is this page, so it opens nothing.
  const steps = pathSteps(path)
  const crumbs: Crumb[] = [
    { label: "SSM", onOpen: steps.length === 0 ? undefined : () => openPath(rootPath) },
    ...steps.map((step, i) => ({
      label: step.label,
      onOpen: i === steps.length - 1 ? undefined : () => openPath(step.path),
    })),
  ]

  return (
    <section className="flex flex-col gap-4" aria-labelledby="parameters-title">
      <PageBreadcrumb crumbs={crumbs} />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 id="parameters-title" className="font-heading text-lg font-medium">
          Parameter Store
        </h1>
        {instance && (
          <div className="flex flex-wrap gap-2">
            <ReadPathDialog instance={instance} path={path} />
            <PasteParametersDialog instance={instance} path={path} />
            <CreateParameterDialog instance={instance} path={path} onCreated={select} />
          </div>
        )}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && (
        <Browser
          instance={instance}
          path={path}
          selected={selected}
          onOpenPath={openPath}
          onSelect={select}
        />
      )}
    </section>
  )
}

/** The open path's toolbar and list, or a search's matches, with the panel beside them. */
function Browser({
  instance,
  path,
  selected,
  onOpenPath,
  onSelect,
}: {
  instance: string
  path: string
  selected: string | undefined
  onOpenPath: (path: string) => void
  onSelect: (name: string | undefined) => void
}) {
  // Every parameter, read once; paths, levels and the search are worked out from their names.
  const parameters = useParameters(instance, "")
  const [query, setQuery] = useState("")
  const searching = query.trim() !== ""

  const all = parameters.data ?? []
  const allNames = all.map((p) => p.name)
  const byName = new Map(all.map((p) => [p.name, p]))
  const summaries = (names: string[]) =>
    names.map((name) => byName.get(name)).filter((p): p is ParameterSummary => p !== undefined)
  const level = levelOf(allNames, path)
  const under = namesUnder(allNames, path)
  const matches = searchNames(allNames, query)
  // A deleted parameter's panel closes.
  const onDeleted = (deleted: string[]) => {
    if (selected && deleted.includes(selected)) onSelect(undefined)
  }

  let body: React.ReactNode
  if (parameters.isPending) {
    body = (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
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
  } else if (searching && matches.length === 0) {
    body = (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <SearchIcon />
          </EmptyMedia>
          <EmptyTitle>No names contain {query.trim()}</EmptyTitle>
          <EmptyDescription>The search looks through every name, at every path.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  } else if (!searching && under.length === 0) {
    body = (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            {path === rootPath ? <KeyRoundIcon /> : <FolderOpenIcon />}
          </EmptyMedia>
          <EmptyTitle>
            {path === rootPath ? "No parameters yet" : `Nothing under ${path}`}
          </EmptyTitle>
          <EmptyDescription>
            Create or paste parameters here, or deploy a stack that has some.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  } else {
    // Keyed by what it shows, so ticks never outlive their path or search.
    body = (
      <ParameterList
        key={searching ? `search:${query.trim()}` : path}
        instance={instance}
        path={searching ? rootPath : path}
        paths={searching ? [] : level.paths}
        parameters={summaries(searching ? matches : level.names)}
        allNames={allNames}
        selected={selected}
        refreshing={parameters.isFetching}
        onRefresh={() => parameters.refetch()}
        onOpenPath={onOpenPath}
        onSelect={onSelect}
        onDeleted={onDeleted}
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Input
          aria-label="Search all names"
          placeholder="Search all names: db/host"
          className="w-72"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onValueChange={(value) => setQuery(value)}
        />
        {path !== rootPath && under.length > 0 && (
          <DeletePathDialog instance={instance} path={path} names={under} onDeleted={onDeleted} />
        )}
      </div>
      <div
        className={
          selected ? "grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_32rem]" : "flex flex-col"
        }
      >
        {body}
        {selected && (
          // A new key per parameter, so a revealed value never carries over to the next one.
          <ParameterPanel
            key={selected}
            instance={instance}
            name={selected}
            summary={byName.get(selected)}
            onOpen={onSelect}
            onClose={() => onSelect(undefined)}
          />
        )}
      </div>
    </div>
  )
}
