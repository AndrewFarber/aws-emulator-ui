import { useNavigate } from "@tanstack/react-router"
import { KeyRoundIcon, PlusIcon } from "lucide-react"
import { useId, useState } from "react"

import type { LambdaEventSourceMapping, LambdaFunction } from "@/api/lambda/client"
import {
  useCreateSqsMapping,
  useDeleteMapping,
  useEventSourceMappings,
  useGrantLambdaSqsAccess,
  useSetMappingEnabled,
} from "@/api/lambda/queries"
import { useQueues } from "@/api/sqs/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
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
import { toast } from "@/components/ui/toast"
import { errorMessage, formatDate } from "@/lib/format"
import { isWithin } from "./settings-fields"

/** The batch sizes an SQS trigger takes without a batching window. */
const batchLimits = { min: 1, max: 10 }

/** The SQS ARN prefix, which tells an SQS event source from a stream or a broker. */
const sqsArnPrefix = "arn:aws:sqs:"

/** A queue's name: the last part of its ARN. */
function queueNameFromArn(arn: string): string {
  return arn.slice(arn.lastIndexOf(":") + 1)
}

/**
 * A function's event source mappings: SQS queues Lambda reads and invokes the
 * function with. Add one, pause or resume it, or delete it.
 */
export function Triggers({ instance, fn }: { instance: string; fn: LambdaFunction }) {
  const mappings = useEventSourceMappings(instance, fn.name)

  let body: React.ReactNode
  if (mappings.isPending) {
    body = <Skeleton className="h-16" />
  } else if (mappings.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list triggers</AlertTitle>
        <AlertDescription>{errorMessage(mappings.error)}</AlertDescription>
      </Alert>
    )
  } else if (mappings.data.length === 0) {
    body = <p className="text-sm text-muted-foreground">No triggers yet.</p>
  } else {
    body = <MappingTable instance={instance} mappings={mappings.data} />
  }

  return (
    <div className="flex flex-col gap-6">
      <AddSqsTrigger instance={instance} fn={fn} />
      <section aria-labelledby="mappings-title" className="flex flex-col gap-3">
        <h3 id="mappings-title" className="font-heading font-medium">
          Event source mappings
        </h3>
        {body}
      </section>
    </div>
  )
}

function MappingTable({
  instance,
  mappings,
}: {
  instance: string
  mappings: LambdaEventSourceMapping[]
}) {
  const navigate = useNavigate()
  const setEnabled = useSetMappingEnabled(instance)
  const deleteMapping = useDeleteMapping(instance)

  async function onToggle(mapping: LambdaEventSourceMapping, enabled: boolean) {
    try {
      await setEnabled.mutateAsync({ uuid: mapping.uuid, enabled })
    } catch (err) {
      toast.error(enabled ? "Couldn't enable the trigger" : "Couldn't disable the trigger", {
        description: errorMessage(err),
      })
    }
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Source</TableHead>
          <TableHead className="text-right">Batch size</TableHead>
          <TableHead>State</TableHead>
          <TableHead>Last result</TableHead>
          <TableHead>Last modified</TableHead>
          <TableHead>Enabled</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {mappings.map((m) => {
          const sqs = m.sourceArn.startsWith(sqsArnPrefix)
          const source = sqs ? queueNameFromArn(m.sourceArn) : m.sourceArn
          const label = sqs ? `queue "${source}"` : source
          const enabled = m.state === "Enabled" || m.state === "Enabling"
          return (
            <TableRow key={m.uuid}>
              <TableCell>
                {sqs ? (
                  <Button
                    variant="link"
                    className="h-auto px-0"
                    onClick={() => navigate({ to: "/sqs/$queue", params: { queue: source } })}
                  >
                    SQS: {source}
                  </Button>
                ) : (
                  <span className="font-mono text-xs break-all">{source}</span>
                )}
              </TableCell>
              <TableCell className="text-right">{m.batchSize}</TableCell>
              <TableCell>
                <Badge variant={m.state === "Enabled" ? "outline" : "secondary"}>{m.state}</Badge>
              </TableCell>
              <TableCell className="text-muted-foreground">
                {m.lastProcessingResult || "—"}
              </TableCell>
              <TableCell className="text-muted-foreground">
                {m.lastModified ? formatDate(m.lastModified) : "—"}
              </TableCell>
              <TableCell>
                <Switch
                  aria-label={`Trigger from ${label} enabled`}
                  checked={enabled}
                  disabled={m.state !== "Enabled" && m.state !== "Disabled"}
                  onCheckedChange={(next) => onToggle(m, next)}
                />
              </TableCell>
              <TableCell>
                <ConfirmDelete
                  what={`trigger from ${label}`}
                  description="The source stays; Lambda stops reading it for this function."
                  onConfirm={() => deleteMapping.mutateAsync(m.uuid)}
                />
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

/** Adds an SQS queue as a trigger, and can grant the function's role what reading it takes. */
function AddSqsTrigger({ instance, fn }: { instance: string; fn: LambdaFunction }) {
  const batchId = useId()
  const queues = useQueues(instance)
  const [queueUrl, setQueueUrl] = useState("")
  const [batchSize, setBatchSize] = useState("10")
  const create = useCreateSqsMapping(instance, fn.name)
  const grant = useGrantLambdaSqsAccess(instance)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await create.mutateAsync({ queueUrl, batchSize: Number(batchSize) })
    } catch {
      return // shown under the form
    }
    toast.success("Added the trigger", {
      description: "Messages sent to the queue now invoke the function.",
    })
    setQueueUrl("")
  }

  async function onGrant() {
    try {
      await grant.mutateAsync(fn.role)
    } catch (err) {
      toast.error("Couldn't grant SQS access", { description: errorMessage(err) })
      return
    }
    toast.success("Granted SQS access", {
      description: "Attached AWSLambdaSQSQueueExecutionRole to the function's role.",
    })
    create.reset()
  }

  const batchValid = isWithin(batchSize, batchLimits)
  const ready = queueUrl !== "" && batchValid

  return (
    <section
      aria-labelledby="add-trigger-title"
      className="flex flex-col gap-3 rounded-lg border p-4"
    >
      <h3 id="add-trigger-title" className="font-heading font-medium">
        Add an SQS trigger
      </h3>
      <p className="text-sm text-muted-foreground">
        Lambda polls the queue and invokes the function with batches of messages, deleting them when
        it succeeds. It reads the queue as the function's role, which needs sqs:ReceiveMessage,
        sqs:DeleteMessage and sqs:GetQueueAttributes: AWS Emulator checks this when the trigger is
        added, as AWS does.
      </p>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <Field className="w-64">
          <FieldLabel>Queue</FieldLabel>
          <Select
            value={queueUrl}
            onValueChange={(next) => setQueueUrl((next as string | null) ?? "")}
          >
            <SelectTrigger aria-label="Queue" className="w-full">
              <SelectValue placeholder={queues.data?.length ? "Pick a queue" : "No queues yet"} />
            </SelectTrigger>
            <SelectContent>
              {(queues.data ?? []).map((q) => (
                <SelectItem key={q.url} value={q.url} label={q.name}>
                  {q.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field className="w-32" data-invalid={!batchValid || undefined}>
          <FieldLabel htmlFor={batchId}>Batch size</FieldLabel>
          <Input
            id={batchId}
            type="number"
            min={batchLimits.min}
            max={batchLimits.max}
            value={batchSize}
            onValueChange={(value) => setBatchSize(value)}
            aria-invalid={!batchValid || undefined}
          />
        </Field>
        <Button type="submit" disabled={!ready || create.isPending}>
          <PlusIcon data-icon="inline-start" />
          {create.isPending ? "Adding…" : "Add trigger"}
        </Button>
        <Button type="button" variant="outline" disabled={grant.isPending} onClick={onGrant}>
          <KeyRoundIcon data-icon="inline-start" />
          {grant.isPending ? "Granting…" : "Grant SQS access to the role"}
        </Button>
      </form>
      <FieldDescription>
        Batch size: {batchLimits.min} to {batchLimits.max} messages per invocation. Granting
        attaches the AWS managed policy AWSLambdaSQSQueueExecutionRole (which also allows writing
        logs) to {fn.role}.
      </FieldDescription>
      {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
    </section>
  )
}
