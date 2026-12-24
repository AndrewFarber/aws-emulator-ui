import { useNavigate } from "@tanstack/react-router"
import { PlusIcon, SettingsIcon } from "lucide-react"
import { useState } from "react"
import type { SesConfigurationSet, SesEventDestination } from "@/api/ses/client"
import {
  useAddSesSnsDestination,
  useCreateSesConfigurationSet,
  useDeleteSesConfigurationSet,
  useSesConfigurationSets,
  useSetSesConfigurationSetSending,
} from "@/api/ses/queries"
import { useTopics } from "@/api/sns/queries"
import type { RegionParams } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { ConfirmDelete } from "@/components/confirm-delete"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { useWhere } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { arnName } from "@/lib/arn"
import { errorMessage } from "@/lib/format"
import { whereText } from "@/lib/region-choice"

/** The events a destination can publish, as SES names them. */
const eventTypes = [
  "SEND",
  "DELIVERY",
  "BOUNCE",
  "COMPLAINT",
  "REJECT",
  "RENDERING_FAILURE",
] as const

/** A configuration set name SES accepts: letters, digits, _ and -, up to 64. */
const setNamePattern = /^[\w-]{1,64}$/

/** SES's configuration sets: whether each sends, and where its events go. */
export function ConfigurationSetsPage() {
  const where = useWhere()
  return (
    <section className="flex flex-col gap-4" aria-labelledby="ses-sets-title">
      <PageBreadcrumb crumbs={[{ label: "SES" }, { label: "Configuration sets" }]} />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 id="ses-sets-title" className="font-heading text-lg font-medium">
          Configuration sets
        </h1>
        <CreateSetDialog where={where} />
      </div>
      <p className="text-sm text-muted-foreground">
        A send names a set to apply its rules: pausing it makes SES refuse the send. Its event
        destinations publish what happened to each message; this instance didn&apos;t deliver them
        to an SNS topic when probed, so don&apos;t count on them here.
      </p>
      <SetList where={where} />
    </section>
  )
}

function SetList({ where }: { where: RegionParams }) {
  const sets = useSesConfigurationSets(where)
  if (sets.isPending) return <Skeleton className="h-16" />
  if (sets.isError) {
    return <CallFailed error={sets.error}>Couldn&apos;t list configuration sets</CallFailed>
  }
  if (sets.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <SettingsIcon />
          </EmptyMedia>
          <EmptyTitle>No configuration sets</EmptyTitle>
          <EmptyDescription>Create one, then name it when sending.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <ul aria-label="Configuration sets" className="flex flex-col gap-4">
      {sets.data.map((set) => (
        <SetCard key={set.name} where={where} set={set} />
      ))}
    </ul>
  )
}

function SetCard({ where, set }: { where: RegionParams; set: SesConfigurationSet }) {
  const sending = useSetSesConfigurationSetSending(where)
  const remove = useDeleteSesConfigurationSet(where)

  async function onSending(enabled: boolean) {
    try {
      await sending.mutateAsync({ name: set.name, enabled })
    } catch (err) {
      toast.error(`Couldn't change ${set.name}`, { description: errorMessage(err) })
      return
    }
    toast.success(enabled ? `${set.name} sends again` : `${set.name} is paused`)
  }

  return (
    <li className="flex flex-col gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-heading font-medium">{set.name}</h2>
        <div className="flex items-center gap-3">
          <Label>
            <Switch
              aria-label={`Sending through ${set.name}`}
              checked={set.sendingEnabled}
              disabled={sending.isPending}
              onCheckedChange={(next) => void onSending(next)}
            />
            {set.sendingEnabled ? "Sending" : "Paused"}
          </Label>
          <ConfirmDelete
            what={`configuration set ${set.name}`}
            onConfirm={() => remove.mutateAsync(set.name)}
          />
        </div>
      </div>
      {set.destinations.length === 0 ? (
        <p className="text-sm text-muted-foreground">No event destinations.</p>
      ) : (
        <ul
          aria-label={`Event destinations of ${set.name}`}
          className="flex flex-col gap-1 text-sm"
        >
          {set.destinations.map((d) => (
            <Destination key={d.name} destination={d} />
          ))}
        </ul>
      )}
      <div>
        <AddSnsDestinationDialog where={where} set={set.name} />
      </div>
    </li>
  )
}

/** One destination: where it sends (an SNS topic links to its page), and which events. */
function Destination({ destination: d }: { destination: SesEventDestination }) {
  const navigate = useNavigate()
  const topic = d.kind === "SNS" ? arnName(d.target) : undefined
  return (
    <li className="flex flex-wrap items-center gap-2">
      <span className="font-medium">{d.name}</span>
      <Badge variant="outline">{d.kind}</Badge>
      {topic ? (
        <Button
          variant="link"
          className="h-auto px-0"
          onClick={() => navigate({ to: "/sns/topics/$topic", params: { topic } })}
        >
          {topic}
        </Button>
      ) : (
        <span className="font-mono text-xs break-all">{d.target}</span>
      )}
      <span className="text-xs text-muted-foreground">
        {d.enabled ? "" : "disabled · "}
        {d.eventTypes.join(", ").toLowerCase()}
      </span>
    </li>
  )
}

function CreateSetDialog({ where }: { where: RegionParams }) {
  const [name, setName] = useState("")
  const create = useCreateSesConfigurationSet(where)
  const valid = setNamePattern.test(name)

  const dialog = useFormDialog({
    mutation: create,
    onClose: () => setName(""),
    holdWhilePending: true,
  })

  async function save() {
    await create.mutateAsync(name)
    toast.success(`Created configuration set ${name}`)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Create configuration set
        </>
      }
      title="Create configuration set"
      description={<>In {whereText(where)} only; nothing reaches real AWS.</>}
      mutation={create}
      onSubmit={save}
      submitLabel="Create"
      pendingLabel="Creating…"
      disabled={!valid}
    >
      <Field>
        <FieldLabel htmlFor="ses-set-name">Name</FieldLabel>
        <Input
          id="ses-set-name"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          value={name}
          onValueChange={(next) => setName(next)}
        />
        <FieldDescription>Up to 64 letters, digits, _ and -.</FieldDescription>
      </Field>
    </FormDialog>
  )
}

function AddSnsDestinationDialog({ where, set }: { where: RegionParams; set: string }) {
  const [name, setName] = useState("to-sns")
  const [topicArn, setTopicArn] = useState("")
  const [chosen, setChosen] = useState<string[]>(["SEND", "DELIVERY", "BOUNCE", "COMPLAINT"])
  const topics = useTopics(where)
  const add = useAddSesSnsDestination(where, set)

  const dialog = useFormDialog({ mutation: add, holdWhilePending: true })

  async function save() {
    await add.mutateAsync({ name, topicArn, eventTypes: chosen })
    toast.success(`Added ${name} to ${set}`)
  }

  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <PlusIcon data-icon="inline-start" />
        Add SNS destination
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={dialog.submit(save)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Add an SNS event destination to {set}</DialogTitle>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="ses-destination-name">Name</FieldLabel>
            <Input
              id="ses-destination-name"
              autoComplete="off"
              spellCheck={false}
              value={name}
              onValueChange={(next) => setName(next)}
            />
          </Field>
          <Field>
            <FieldLabel>Topic</FieldLabel>
            <Select
              value={topicArn || null}
              placeholder="Pick a topic"
              onValueChange={(next) => setTopicArn((next as string | null) ?? "")}
            >
              <SelectTrigger aria-label="Topic" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(topics.data ?? []).map((t) => (
                  <SelectItem key={t.arn} value={t.arn} label={t.name}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <fieldset className="grid grid-cols-2 gap-2 text-sm">
            <legend className="mb-1 text-sm font-medium">Events</legend>
            {eventTypes.map((type) => (
              <Label key={type}>
                <Checkbox
                  checked={chosen.includes(type)}
                  onCheckedChange={(on) =>
                    setChosen((list) =>
                      on === true ? [...list, type] : list.filter((t) => t !== type),
                    )
                  }
                />
                {type.toLowerCase().replace("_", " ")}
              </Label>
            ))}
          </fieldset>
          {add.isError && <FieldError>{errorMessage(add.error)}</FieldError>}
          <DialogFooter>
            <Button
              type="submit"
              disabled={
                name.trim() === "" || topicArn === "" || chosen.length === 0 || add.isPending
              }
            >
              {add.isPending ? "Adding…" : "Add"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
