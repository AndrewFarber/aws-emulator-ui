import { CopyPlusIcon, PencilIcon, PlusIcon } from "lucide-react"
import { type ReactElement, useState } from "react"

import type { GroupInput, Pair, XRayGroup } from "@/api/xray/client"
import {
  useCountMatching,
  useCreateXRayGroup,
  useUpdateXRayGroup,
  useXRayTags,
} from "@/api/xray/queries"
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
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
// Follow-up: share S3's pairs editor from components/ rather than importing it from S3.
import { PairsEditor } from "@/features/s3/pairs-editor"
import { errorMessage } from "@/lib/format"
import { cloneName, groupNameProblem, isDefaultGroup, tagChanges, tagsProblem } from "./groups"

/** How far back "Try it" looks for traces a filter expression matches. */
const tryRangeMs = 15 * 60_000

/** What the group form holds, as typed. */
type GroupFields = {
  name: string
  filterExpression: string
  insights: boolean
  notifications: boolean
  tags: Pair[]
}

/** Creates a group, empty or as a clone of another: "<name>-clone", with its fields and tags. */
export function CreateGroupDialog({ instance, from }: { instance: string; from?: XRayGroup }) {
  const [open, setOpen] = useState(false)
  const create = useCreateXRayGroup(instance)
  // A clone copies its group's tags too; read once its dialog opens.
  const tags = useXRayTags(instance, from?.arn ?? "", open && from !== undefined)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) create.reset()
  }

  async function save(fields: GroupFields) {
    const name = fields.name.trim()
    await create.mutateAsync({ name, input: groupInput(fields), tags: trimmed(fields.tags) })
    toast.success(`Created group ${name}`)
    setOpen(false)
  }

  const trigger: ReactElement = from ? (
    <Button variant="ghost" size="icon-sm" aria-label={`Clone group ${from.name}`} />
  ) : (
    <Button />
  )

  let body: React.ReactNode
  if (from && tags.isPending) {
    body = <Skeleton className="h-40" />
  } else if (from && tags.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the tags of {from.name}</AlertTitle>
        <AlertDescription>{errorMessage(tags.error)}</AlertDescription>
      </Alert>
    )
  } else {
    const initial: GroupFields = from
      ? {
          name: cloneName(from.name),
          filterExpression: from.filterExpression,
          insights: from.insights,
          notifications: from.notifications,
          tags: tags.data ?? [],
        }
      : { name: "", filterExpression: "", insights: false, notifications: false, tags: [] }
    body = (
      <GroupForm
        instance={instance}
        initial={initial}
        nameEditable
        filterEditable
        submitLabel={create.isPending ? "Creating…" : "Create"}
        pending={create.isPending}
        error={create.isError ? errorMessage(create.error) : undefined}
        onSave={save}
      />
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={trigger}>
        {from ? (
          <CopyPlusIcon />
        ) : (
          <>
            <PlusIcon data-icon="inline-start" />
            Create group
          </>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{from ? `Clone group ${from.name}` : "Create group"}</DialogTitle>
          <DialogDescription>
            A name and a filter expression; X-Ray puts every later trace it matches in the group. In{" "}
            {instance} only; nothing reaches real AWS.
          </DialogDescription>
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  )
}

/** Edits a group's filter expression, insights and tags; its name can't change. */
export function EditGroupDialog({ instance, group }: { instance: string; group: XRayGroup }) {
  const [open, setOpen] = useState(false)
  const update = useUpdateXRayGroup(instance)
  const tags = useXRayTags(instance, group.arn, open)
  const isDefault = isDefaultGroup(group)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) update.reset()
  }

  async function save(fields: GroupFields) {
    const { set, remove } = tagChanges(tags.data ?? [], fields.tags)
    await update.mutateAsync({ arn: group.arn, input: groupInput(fields), set, remove })
    toast.success(`Saved group ${group.name}`)
    setOpen(false)
  }

  let body: React.ReactNode
  if (tags.isPending) {
    body = <Skeleton className="h-40" />
  } else if (tags.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the group's tags</AlertTitle>
        <AlertDescription>{errorMessage(tags.error)}</AlertDescription>
      </Alert>
    )
  } else {
    body = (
      <GroupForm
        instance={instance}
        initial={{
          name: group.name,
          filterExpression: group.filterExpression,
          insights: group.insights,
          notifications: group.notifications,
          tags: tags.data,
        }}
        nameEditable={false}
        filterEditable={!isDefault}
        submitLabel={update.isPending ? "Saving…" : "Save"}
        pending={update.isPending}
        error={update.isError ? errorMessage(update.error) : undefined}
        onSave={save}
      />
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label={`Edit group ${group.name}`} />}
      >
        <PencilIcon />
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit group {group.name}</DialogTitle>
          <DialogDescription>
            A new filter expression applies only to traces that arrive after it.
            {isDefault && " The Default group's filter expression can't change."}
          </DialogDescription>
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  )
}

/** The fields as UpdateGroup and CreateGroup take them; notifications need insights. */
function groupInput(fields: GroupFields): GroupInput {
  return {
    filterExpression: fields.filterExpression.trim(),
    insights: fields.insights,
    notifications: fields.insights && fields.notifications,
  }
}

/** Tags with their keys trimmed, as they're saved. */
function trimmed(tags: Pair[]): Pair[] {
  return tags.map((tag) => ({ key: tag.key.trim(), value: tag.value }))
}

function GroupForm(props: {
  instance: string
  initial: GroupFields
  nameEditable: boolean
  filterEditable: boolean
  submitLabel: string
  pending: boolean
  error?: string
  onSave: (fields: GroupFields) => Promise<void>
}) {
  const [fields, setFields] = useState(props.initial)
  const set = (change: Partial<GroupFields>) => setFields({ ...fields, ...change })
  const nameProblem = props.nameEditable ? groupNameProblem(fields.name) : undefined
  const tagProblem = tagsProblem(fields.tags)
  const valid = nameProblem === undefined && tagProblem === undefined

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await props.onSave(fields)
    } catch {
      // shown under the form
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <Field data-invalid={fields.name && nameProblem ? true : undefined}>
        <FieldLabel htmlFor="xray-group-name">Name</FieldLabel>
        <Input
          id="xray-group-name"
          autoFocus={props.nameEditable}
          autoComplete="off"
          spellCheck={false}
          required
          disabled={!props.nameEditable}
          placeholder="e.g. checkout-faults"
          value={fields.name}
          onValueChange={(value) => set({ name: value })}
        />
        <FieldDescription>
          Up to 32 letters, digits and dashes. A group can't be renamed.
        </FieldDescription>
        {fields.name && nameProblem && <FieldError>{nameProblem}</FieldError>}
      </Field>
      <Field>
        <FieldLabel htmlFor="xray-group-filter">Filter expression</FieldLabel>
        <Textarea
          id="xray-group-filter"
          spellCheck={false}
          className="min-h-20 font-mono text-xs"
          disabled={!props.filterEditable}
          placeholder='e.g. fault OR service("checkout")'
          value={fields.filterExpression}
          onChange={(e) => set({ filterExpression: e.target.value })}
        />
        {props.filterEditable && (
          <TryFilter instance={props.instance} expression={fields.filterExpression} />
        )}
      </Field>
      <div className="flex items-center gap-3 text-sm">
        <Switch
          aria-label="Insights"
          checked={fields.insights}
          onCheckedChange={(insights) => set({ insights })}
        />
        <span>Insights: X-Ray looks for anomalies in the group's traces</span>
      </div>
      <div className="flex items-center gap-3 text-sm">
        <Switch
          aria-label="Notifications"
          disabled={!fields.insights}
          checked={fields.insights && fields.notifications}
          onCheckedChange={(notifications) => set({ notifications })}
        />
        <span>Notifications: EventBridge events for its insights</span>
      </div>
      <Field>
        <FieldLabel>Tags</FieldLabel>
        <PairsEditor pairs={fields.tags} onChange={(tags) => set({ tags })} what="tag" />
        {tagProblem && <FieldError>{tagProblem}</FieldError>}
      </Field>
      {props.error && <FieldError>{props.error}</FieldError>}
      <DialogFooter>
        <Button type="submit" disabled={!valid || props.pending}>
          {props.submitLabel}
        </Button>
      </DialogFooter>
    </form>
  )
}

/**
 * Counts the traces of the last 15 minutes a filter expression matches, before
 * saving it; X-Ray's own error shows for one it can't read.
 */
function TryFilter({ instance, expression }: { instance: string; expression: string }) {
  const count = useCountMatching(instance)
  // What the count was for, so editing the expression clears it.
  const [tried, setTried] = useState<string | undefined>(undefined)
  const current = tried === expression.trim()

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <Button
        variant="outline"
        size="xs"
        disabled={count.isPending}
        onClick={() => {
          const filter = expression.trim()
          setTried(filter)
          count.mutate({ filter, rangeMs: tryRangeMs })
        }}
      >
        Try it
      </Button>
      {current && count.isPending && <span className="text-muted-foreground">Counting…</span>}
      {current && count.isSuccess && (
        <span className="text-muted-foreground">
          Matches {count.data} {count.data === 1 ? "trace" : "traces"} of the last 15 minutes.
        </span>
      )}
      {current && count.isError && (
        <span className="text-destructive">{errorMessage(count.error)}</span>
      )}
    </div>
  )
}
