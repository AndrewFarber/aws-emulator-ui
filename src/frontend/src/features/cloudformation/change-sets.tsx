import { PlayIcon } from "lucide-react"
import { useState } from "react"

import type { StackDetails } from "@/api/cloudformation/client"
import {
  useDeleteChangeSet,
  useExecuteChangeSet,
  useStackChangeSet,
  useStackChangeSets,
} from "@/api/cloudformation/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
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
import { CreateChangeSetDialog } from "./create-change-set-dialog"
import { StackStatusBadge } from "./labels"

/** A stack's change sets: create one for a new template, review its changes, execute or discard it. */
export function ChangeSets({
  instance,
  stack,
  settling,
}: {
  instance: string
  stack: StackDetails
  /** While the stack is changing, no change set can be created or executed. */
  settling: boolean
}) {
  const changeSets = useStackChangeSets(instance, stack.name)
  const [selected, setSelected] = useState<string>()

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          A change set shows what a new template would change before anything does.
        </p>
        <CreateChangeSetDialog
          instance={instance}
          stack={stack}
          disabled={settling}
          onCreated={setSelected}
        />
      </div>
      {changeSets.isPending && <Skeleton className="h-16" />}
      {changeSets.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't list change sets</AlertTitle>
          <AlertDescription>{errorMessage(changeSets.error)}</AlertDescription>
        </Alert>
      )}
      {changeSets.data?.length === 0 && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No change sets</EmptyTitle>
            <EmptyDescription>
              Executed change sets leave the list once the stack has updated.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {changeSets.data && changeSets.data.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Execution</TableHead>
              <TableHead>Created</TableHead>
              <TableHead>Reason</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {changeSets.data.map((c) => (
              <TableRow key={c.id}>
                <TableCell>
                  <Button
                    variant="link"
                    className="h-auto px-0"
                    onClick={() => setSelected(c.name)}
                  >
                    {c.name}
                  </Button>
                </TableCell>
                <TableCell>
                  <StackStatusBadge status={c.status} />
                </TableCell>
                <TableCell>{c.executionStatus || "—"}</TableCell>
                <TableCell className="text-muted-foreground">{formatDate(c.created)}</TableCell>
                <TableCell className="max-w-md text-xs whitespace-normal text-muted-foreground">
                  {c.statusReason ?? "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {selected && (
        <ChangeSetDetail
          instance={instance}
          stack={stack.name}
          changeSet={selected}
          settling={settling}
          onDone={() => setSelected(undefined)}
        />
      )}
    </div>
  )
}

/** One change set's changes, with executing or discarding it. */
function ChangeSetDetail({
  instance,
  stack,
  changeSet,
  settling,
  onDone,
}: {
  instance: string
  stack: string
  changeSet: string
  settling: boolean
  /** After it's executed or deleted, it's no longer the one shown. */
  onDone: () => void
}) {
  const details = useStackChangeSet(instance, stack, changeSet)
  const execute = useExecuteChangeSet(instance, stack)
  const discard = useDeleteChangeSet(instance, stack)

  if (details.isPending) {
    return <Skeleton className="h-24" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read change set {changeSet}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  const c = details.data
  const executable = c.executionStatus === "AVAILABLE" && !settling
  const what = `change set "${c.name}"`

  return (
    <section
      className="flex flex-col gap-3 rounded-lg border p-4"
      aria-labelledby="change-set-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 id="change-set-title" className="font-medium">
            {c.name}
          </h2>
          <StackStatusBadge status={c.status} />
        </div>
        <div className="flex items-center gap-2">
          <ConfirmButton
            trigger={<Button disabled={!executable} />}
            title={`Execute ${what}?`}
            description="The stack updates to the change set's template. Stack resources marked for replacement are deleted and created again."
            confirmLabel="Execute"
            agentConfirm={`Updates stack "${stack}" with ${what}`}
            done={`Executing ${what}`}
            failed={`Couldn't execute ${what}`}
            onConfirm={async () => {
              await execute.mutateAsync(c.name)
              onDone()
            }}
          >
            <PlayIcon data-icon="inline-start" />
            Execute
          </ConfirmButton>
          <ConfirmDelete
            what={what}
            description="The stack stays as it is."
            onConfirm={async () => {
              await discard.mutateAsync(c.name)
              onDone()
            }}
          />
        </div>
      </div>
      {c.statusReason && <p className="text-sm text-muted-foreground">{c.statusReason}</p>}
      {c.changes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No stack resource changes.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Action</TableHead>
              <TableHead>Logical ID</TableHead>
              <TableHead>Physical ID</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Replacement</TableHead>
              <TableHead>Changes</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {c.changes.map((change) => (
              <TableRow key={change.logicalId}>
                <TableCell>{change.action}</TableCell>
                <TableCell>{change.logicalId}</TableCell>
                <TableCell className="max-w-xs truncate font-mono text-xs">
                  {change.physicalId ?? "—"}
                </TableCell>
                <TableCell className="font-mono text-xs">{change.type}</TableCell>
                <TableCell>{change.replacement ?? "—"}</TableCell>
                <TableCell className="text-xs">{change.details.join(", ") || "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  )
}
