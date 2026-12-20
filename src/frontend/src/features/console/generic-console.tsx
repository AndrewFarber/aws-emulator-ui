// A generic console: any service's things, built only from its model (ontology
// rule 6). It lists a group's items through its list operation (asking first
// for the input it needs, such as the user pool a client is in), shows one
// through its read operation, deletes one, and creates one with a form built
// from the create operation's input. A custom console replaces it page by page.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate, useParams } from "@tanstack/react-router"
import { Trash2Icon } from "lucide-react"
import { useState } from "react"

import { services } from "@/api/client"
import { useServiceDescription, useShapes } from "@/api/queries"
import type { OperationDescription, Shape } from "@/api/types"
import { ConfirmButton } from "@/components/confirm-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { consoleRoute, operationsRoute } from "@/components/nav-paths"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { type Shapes, StructureField } from "@/components/shape-field"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { CallPanel } from "@/features/catalog/call-panel"
import { serviceViews } from "@/features/service-views"
import { errorMessage } from "@/lib/format"
import { type ConsoleGroup, consoleGroups, groupDocs } from "./groups"
import { inputFor, type Row, sameInput, tableOf } from "./items"

export function GenericConsolePage() {
  const instance = useHealthyInstance()
  const { service } = useParams({ from: consoleRoute })
  const navigate = useNavigate()
  // As on its Operations page: a service with a custom console goes by its label ("S3").
  const label = serviceViews.find((v) => v.service === service)?.label ?? service
  return (
    <section className="flex flex-col gap-4" aria-labelledby="console-title">
      <PageBreadcrumb
        crumbs={[
          { label: "Catalog", onOpen: () => navigate({ to: "/catalog" }) },
          {
            label,
            onOpen: () => navigate({ to: operationsRoute, params: { service } }),
          },
          { label: "Console" },
        ]}
      />
      <h1 id="console-title" className="font-heading text-lg font-medium">
        {label} console
      </h1>
      <p className="text-sm text-muted-foreground">
        Built from the service&apos;s model alone: what it lists, reads, creates and deletes.
      </p>
      {instance && <Console instance={instance} service={service} />}
    </section>
  )
}

function Console({ instance, service }: { instance: string; service: string }) {
  const description = useServiceDescription(instance, service)
  const [chosen, setChosen] = useState<string>()
  if (description.isPending) return <Skeleton className="h-24" />
  if (description.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t read the service&apos;s model</AlertTitle>
        <AlertDescription>{errorMessage(description.error)}</AlertDescription>
      </Alert>
    )
  }
  const groups = consoleGroups(description.data)
  const group = groups.find((g) => g.name === chosen) ?? groups[0]
  return (
    <div className="grid items-start gap-6 md:grid-cols-[14rem_1fr]">
      <nav aria-label="Things" className="flex flex-col gap-1">
        {groups.map((g) => (
          <Button
            key={g.name}
            variant={g === group ? "secondary" : "ghost"}
            size="sm"
            className="h-auto min-h-7 justify-start py-1 text-left whitespace-normal"
            aria-current={g === group ? "page" : undefined}
            onClick={() => setChosen(g.name)}
          >
            <span>{breakable(g.name)}</span>
          </Button>
        ))}
      </nav>
      {group ? (
        <GroupView key={group.name} instance={instance} service={service} group={group} />
      ) : (
        <p className="text-sm text-muted-foreground">The model has nothing to list or create.</p>
      )}
    </div>
  )
}

/**
 * A name that may wrap between its words: "BucketIntelligentTieringConfiguration"
 * breaks before "Intelligent", "Tiering" and "Configuration". `<wbr>` adds no
 * text, so the button's accessible name stays the name itself.
 */
function breakable(name: string) {
  const words = name.split(/(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/)
  return words.map((word, index) => (
    // Words repeat ("PolicyPolicy"), so their place is their key.
    // biome-ignore lint/suspicious/noArrayIndexKey: see above
    <span key={index}>
      {index > 0 && <wbr />}
      {word}
    </span>
  ))
}

/** AWS's docs for a group, from its model: the first paragraph, or all of them when asked. */
function GroupDocs({ group }: { group: ConsoleGroup }) {
  const [expanded, setExpanded] = useState(false)
  const operation = groupDocs(group)
  if (!operation?.docs) return null
  const paragraphs = operation.docs.split(/\n\s*\n/)
  const shown = expanded ? paragraphs : paragraphs.slice(0, 1)
  return (
    <section aria-label={`${group.name} documentation`} className="flex flex-col items-start gap-1">
      {shown.map((paragraph, index) => (
        // Paragraphs can repeat; their place is their key.
        // biome-ignore lint/suspicious/noArrayIndexKey: see above
        <p key={index} className="text-sm whitespace-pre-line text-muted-foreground">
          {paragraph}
        </p>
      ))}
      {paragraphs.length > 1 && (
        <Button
          variant="link"
          size="sm"
          className="h-auto px-0"
          onClick={() => setExpanded((open) => !open)}
        >
          {expanded ? "Show less" : `Show all of ${operation.name}'s documentation`}
        </Button>
      )}
    </section>
  )
}

function GroupView({
  instance,
  service,
  group,
}: {
  instance: string
  service: string
  group: ConsoleGroup
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [creating, setCreating] = useState(false)
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-heading font-medium">{group.name}</h2>
        {group.create && (
          <Button size="sm" variant="outline" onClick={() => setCreating((open) => !open)}>
            {creating ? "Close" : `Create (${group.create.name})`}
          </Button>
        )}
      </div>
      <GroupDocs group={group} />
      {creating && group.create && (
        <CallPanel
          instance={instance}
          service={service}
          operation={group.create}
          // Every list of this service's console reads again, so the new item shows.
          onCalled={() =>
            void queryClient.invalidateQueries({ queryKey: ["console", instance, service] })
          }
        />
      )}
      {group.list ? (
        <ItemTable instance={instance} service={service} group={group} list={group.list} />
      ) : (
        <p className="text-sm text-muted-foreground">The model has no operation listing these.</p>
      )}
      {group.others.length > 0 && (
        <div className="flex flex-wrap gap-2 text-sm">
          <span className="text-muted-foreground">More:</span>
          {group.others.map((operation) => (
            <Button
              key={operation.name}
              variant="link"
              size="sm"
              className="h-auto px-0"
              onClick={() =>
                navigate({
                  to: operationsRoute,
                  params: { service },
                  search: { operation: operation.name },
                })
              }
            >
              {operation.name}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}

function ItemTable({
  instance,
  service,
  group,
  list,
}: {
  instance: string
  service: string
  group: ConsoleGroup
  list: OperationDescription
}) {
  const ids = [list.input, list.output, group.read?.input, group.delete?.input].filter(
    (id) => id !== undefined,
  )
  const shapes = useShapes(instance, service, ids)
  // The input the person listed with, when the list operation needs some.
  const [listedWith, setListedWith] = useState<Row>()

  if (shapes.isPending) return <Skeleton className="h-16" />
  const byId: Shapes = new Map((shapes.data ?? []).map((shape) => [shape.id, shape]))
  const listInput = list.input ? byId.get(list.input) : undefined
  const needsInput = (listInput?.members ?? []).some((member) => member.required)
  const input = needsInput ? listedWith : {}
  return (
    <div className="flex flex-col gap-4">
      {needsInput && listInput && (
        <ListInputForm shapes={byId} shape={listInput} list={list} onList={setListedWith} />
      )}
      {input && (
        <Items
          key={JSON.stringify(input)}
          instance={instance}
          service={service}
          group={group}
          list={list}
          input={input}
          shapes={byId}
        />
      )}
    </div>
  )
}

/**
 * The list operation's input, for one that needs some: a user pool's clients
 * are listed within a pool, so the person names it first.
 */
function ListInputForm({
  shapes,
  shape,
  list,
  onList,
}: {
  shapes: Shapes
  shape: Shape
  list: OperationDescription
  onList: (input: Row) => void
}) {
  const [input, setInput] = useState<Row>({})
  const required = (shape.members ?? []).filter((member) => member.required)
  const complete = required.every((member) => input[member.name] !== undefined)
  return (
    <form
      aria-label={`${list.name} input`}
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        onList(input)
      }}
    >
      <p className="text-sm text-muted-foreground">{list.name} needs input to list these.</p>
      <StructureField
        shapes={shapes}
        shape={shape}
        shapeId={shape.id}
        label={list.name}
        value={input}
        onChange={(next) => setInput((next ?? {}) as Row)}
        depth={0}
      />
      <Button type="submit" size="sm" className="self-start" disabled={!complete}>
        List
      </Button>
    </form>
  )
}

/** The items the list operation returns for the input, in a table. */
function Items({
  instance,
  service,
  group,
  list,
  input,
  shapes: byId,
}: {
  instance: string
  service: string
  group: ConsoleGroup
  list: OperationDescription
  input: Row
  shapes: Shapes
}) {
  const items = useQuery({
    queryKey: ["console", instance, service, list.name, input],
    queryFn: async () => (await services.call(instance, service, list.name, input)).output,
  })
  const [shown, setShown] = useState<Row>()

  if (items.isPending) return <Skeleton className="h-16" />
  if (items.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>{list.name} failed</AlertTitle>
        <AlertDescription>{errorMessage(items.error)}</AlertDescription>
      </Alert>
    )
  }
  const { rows, columns, bare } = tableOf(items.data, list, byId)
  const readInput = group.read?.input ? byId.get(group.read.input) : undefined
  const deleteInput = group.delete?.input ? byId.get(group.delete.input) : undefined
  return (
    <div className="flex flex-col gap-3">
      <Table aria-label={`${group.name} items`}>
        <TableHeader>
          <TableRow>
            {columns.map((column) => (
              <TableHead key={column}>{column}</TableHead>
            ))}
            <TableHead className="w-0" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={columns.length + 1} className="text-muted-foreground">
                None yet.
              </TableCell>
            </TableRow>
          )}
          {rows.map((row, index) => {
            const readWith = inputFor(readInput, row, bare, input)
            const deleteWith = inputFor(deleteInput, row, bare, input)
            return (
              // Items have no common key; their order is the operation's.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              <TableRow key={index}>
                {columns.map((column) => (
                  <TableCell key={column} className="font-mono text-xs">
                    {readWith && column === columns[0] ? (
                      <Button
                        variant="link"
                        className="h-auto px-0 font-mono text-xs"
                        onClick={() => setShown(readWith)}
                      >
                        {text(row[column])}
                      </Button>
                    ) : (
                      text(row[column])
                    )}
                  </TableCell>
                ))}
                <TableCell>
                  {group.delete && deleteWith && (
                    <DeleteItem
                      instance={instance}
                      service={service}
                      operation={group.delete}
                      input={deleteWith}
                      label={text(row[columns[0]])}
                      onDeleted={() => {
                        // Its details would only fail now that it's gone.
                        if (sameInput(shown, readWith)) setShown(undefined)
                        void items.refetch()
                      }}
                    />
                  )}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
      {shown && group.read && (
        <ItemDetail instance={instance} service={service} read={group.read} input={shown} />
      )}
    </div>
  )
}

function text(value: unknown): string {
  if (value === undefined || value === null) return "—"
  return typeof value === "string" ? value : JSON.stringify(value)
}

function ItemDetail({
  instance,
  service,
  read,
  input,
}: {
  instance: string
  service: string
  read: OperationDescription
  input: Row
}) {
  const detail = useQuery({
    queryKey: ["console", instance, service, read.name, input],
    queryFn: async () => (await services.call(instance, service, read.name, input)).output,
  })
  return (
    <section aria-label={read.name} className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{read.name}</h3>
      {detail.isPending && <Skeleton className="h-16" />}
      {detail.isError && (
        <Alert variant="destructive">
          <AlertTitle>{read.name} failed</AlertTitle>
          <AlertDescription>{errorMessage(detail.error)}</AlertDescription>
        </Alert>
      )}
      {detail.isSuccess && (
        <pre className="max-h-96 overflow-auto rounded-md bg-muted p-3 font-mono text-xs">
          {JSON.stringify(detail.data, null, 2)}
        </pre>
      )}
    </section>
  )
}

function DeleteItem(props: {
  instance: string
  service: string
  operation: OperationDescription
  input: Row
  label: string
  onDeleted: () => void
}) {
  const remove = useMutation({
    mutationFn: () =>
      services.call(props.instance, props.service, props.operation.name, props.input),
    onSuccess: props.onDeleted,
  })
  return (
    <ConfirmButton
      trigger={<Button variant="ghost" size="icon-sm" aria-label={`Delete ${props.label}`} />}
      title={`Delete ${props.label}?`}
      description={`This sends ${props.operation.name} to ${props.instance}.`}
      confirmLabel="Delete"
      agentConfirm={`Calls ${props.service} ${props.operation.name} on ${props.instance}`}
      done={`${props.operation.name} answered`}
      failed={`${props.operation.name} failed`}
      onConfirm={() => remove.mutateAsync()}
    >
      <Trash2Icon />
    </ConfirmButton>
  )
}
