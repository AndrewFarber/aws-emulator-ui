import { useNavigate } from "@tanstack/react-router"
import { RefreshCwIcon, SettingsIcon } from "lucide-react"
import { useState } from "react"
import { lambdaFunctionName } from "@/api/lambda/map"
import { useFunctions } from "@/api/lambda/queries"
import type { SecretRotation } from "@/api/secretsmanager/client"
import { useCancelRotation, useRotateSecret } from "@/api/secretsmanager/queries"
import type { RegionParams } from "@/api/types"
import { ConfirmButton } from "@/components/confirm-button"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import { errorMessage, formatDate } from "@/lib/format"
import { whereText } from "@/lib/region-choice"
import {
  type RotationForm,
  rotationForm,
  rotationFormProblem,
  rotationSchedule,
  rotationSetup,
} from "./rotation"

/**
 * How a secret rotates: its status, function (linked to the Lambda console),
 * schedule and dates; Rotate now, Edit rotation and Turn off. While a
 * rotation runs, the page polls (pending); timedOut says it ran past a minute.
 */
export function SecretRotationSection({
  where,
  secret,
  rotation,
  pending,
  timedOut,
  scheduled,
}: {
  where: RegionParams
  secret: string
  rotation: SecretRotation
  pending: boolean
  timedOut: boolean
  /** Whether the secret is scheduled for deletion, when nothing can change. */
  scheduled: boolean
}) {
  const navigate = useNavigate()
  const rotate = useRotateSecret(where, secret)
  const cancel = useCancelRotation(where, secret)
  const fn = rotation.lambdaArn ? lambdaFunctionName(rotation.lambdaArn) : undefined
  const date = (iso?: string) => (iso ? formatDate(iso) : "—")

  async function rotateNow() {
    try {
      await rotate.mutateAsync(undefined)
    } catch (err) {
      toast.error(`Couldn't rotate ${secret}`, { description: errorMessage(err) })
      return
    }
    toast.success(`Started rotating ${secret}`)
  }

  let functionCell: React.ReactNode = "—"
  if (fn) {
    functionCell = (
      <Button
        variant="link"
        className="h-auto px-0"
        onClick={() => navigate({ to: "/lambda/$fn", params: { fn } })}
      >
        {fn}
      </Button>
    )
  } else if (rotation.lambdaArn) {
    functionCell = <span className="font-mono text-xs break-all">{rotation.lambdaArn}</span>
  }

  return (
    <section aria-labelledby="rotation-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="rotation-title" className="font-heading font-medium">
          Rotation
        </h2>
        {!scheduled && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={!rotation.lambdaArn || rotate.isPending}
              title={rotation.lambdaArn ? undefined : "Set up rotation first"}
              onClick={rotateNow}
            >
              <RefreshCwIcon data-icon="inline-start" />
              {rotate.isPending ? "Starting…" : "Rotate now"}
            </Button>
            <EditRotationDialog where={where} secret={secret} rotation={rotation} />
            {rotation.enabled && (
              <ConfirmButton
                trigger={<Button variant="outline" size="sm" />}
                title={`Turn off rotation for ${secret}?`}
                description={
                  "Stops automatic rotation and cancels a rotation that is running. The value " +
                  "stays as it is."
                }
                confirmLabel="Turn off"
                agentConfirm={`Turns off rotation for ${secret}`}
                done={`Turned off rotation for ${secret}`}
                failed="Couldn't turn off rotation"
                onConfirm={() => cancel.mutateAsync()}
              >
                Turn off
              </ConfirmButton>
            )}
          </div>
        )}
      </div>
      {pending && !timedOut && (
        <p className="text-sm text-muted-foreground">
          Rotating: a version has AWSPENDING. This page refreshes until it's current.
        </p>
      )}
      {pending && timedOut && (
        <Alert>
          <AlertTitle>Rotation hasn't finished</AlertTitle>
          <AlertDescription>
            A version still has AWSPENDING after a minute. The rotation function's logs, in the
            CloudWatch Logs console, say why; reload the page to look again.
          </AlertDescription>
        </Alert>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Status</dt>
        <dd>{rotation.enabled ? "On" : "Off"}</dd>
        <dt className="text-muted-foreground">Function</dt>
        <dd className="min-w-0">{functionCell}</dd>
        <dt className="text-muted-foreground">Schedule</dt>
        <dd>{rotationSchedule(rotation) ?? "—"}</dd>
        <dt className="text-muted-foreground">Last rotated</dt>
        <dd>{date(rotation.lastRotated)}</dd>
        <dt className="text-muted-foreground">Next rotation</dt>
        <dd>{date(rotation.nextRotation)}</dd>
      </dl>
    </section>
  )
}

/**
 * Sets up rotation (RotateSecret): the Lambda function, from the instance's
 * own, and a schedule in days or as a rate() or cron() expression.
 */
function EditRotationDialog({
  where,
  secret,
  rotation,
}: {
  where: RegionParams
  secret: string
  rotation: SecretRotation
}) {
  const [form, setForm] = useState<RotationForm>(() => rotationForm(rotation))
  const rotate = useRotateSecret(where, secret)

  const dialog = useFormDialog({
    mutation: rotate,
    onOpen: () => {
      // Start from how it rotates now.
      setForm(rotationForm(rotation))
    },
  })

  const problem = rotationFormProblem(form)

  async function save() {
    await rotate.mutateAsync(rotationSetup(form))
    toast.success(`Saved rotation for ${secret}`)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <SettingsIcon data-icon="inline-start" />
          Edit rotation
        </>
      }
      triggerRender={<Button variant="outline" size="sm" />}
      title={<>Rotation for {secret}</>}
      description={
        <>
          The function makes each new value (AWSPENDING), then makes it current. Only in{" "}
          {whereText(where)}.
        </>
      }
      mutation={rotate}
      onSubmit={save}
      submitLabel="Save"
      pendingLabel="Saving…"
      disabled={problem !== undefined}
    >
      <Field>
        <FieldLabel>Rotation function</FieldLabel>
        <RotationFunctionField
          where={where}
          value={form.lambdaArn}
          onChange={(lambdaArn) => setForm({ ...form, lambdaArn })}
        />
      </Field>
      <Field>
        <FieldLabel>Schedule</FieldLabel>
        <Tabs
          value={form.scheduleKind}
          onValueChange={(kind) =>
            setForm({ ...form, scheduleKind: kind as RotationForm["scheduleKind"] })
          }
        >
          <TabsList aria-label="Schedule as">
            <TabsTrigger value="days">Every N days</TabsTrigger>
            <TabsTrigger value="expression">Expression</TabsTrigger>
          </TabsList>
          <TabsContent value="days" className="flex items-center gap-2 pt-3 text-sm">
            <span>Every</span>
            <Input
              aria-label="Days between rotations"
              type="number"
              min={1}
              max={1000}
              className="w-24"
              value={form.days}
              onValueChange={(days) => setForm({ ...form, days })}
            />
            <span>days</span>
          </TabsContent>
          <TabsContent value="expression" className="pt-3">
            <Input
              aria-label="Schedule expression"
              autoComplete="off"
              spellCheck={false}
              className="font-mono"
              placeholder="rate(4 hours) or cron(0 16 1,15 * ? *)"
              value={form.expression}
              onValueChange={(expression) => setForm({ ...form, expression })}
            />
          </TabsContent>
        </Tabs>
      </Field>
      <Field>
        <FieldLabel htmlFor="rotation-duration">Window (optional)</FieldLabel>
        <Input
          id="rotation-duration"
          autoComplete="off"
          spellCheck={false}
          placeholder="e.g. 3h"
          className="w-32"
          value={form.duration}
          onValueChange={(duration) => setForm({ ...form, duration })}
        />
        <FieldDescription>How long each rotation may take, in hours.</FieldDescription>
      </Field>
      <span className="flex items-center gap-3 text-sm">
        <Switch
          aria-label="Rotate immediately"
          checked={form.rotateImmediately}
          onCheckedChange={(rotateImmediately) => setForm({ ...form, rotateImmediately })}
        />
        <span>Rotate immediately, as well as on the schedule</span>
      </span>
      {problem && <FieldError>{problem}</FieldError>}
    </FormDialog>
  )
}

/**
 * Picks the rotation function, by ARN, from the instance's Lambda functions.
 * It lists them only once the dialog is open.
 */
function RotationFunctionField({
  where,
  value,
  onChange,
}: {
  where: RegionParams
  value: string
  onChange: (lambdaArn: string) => void
}) {
  const functions = useFunctions(where)

  if (functions.isPending) {
    return <Skeleton className="h-8" />
  }
  if (functions.isError) {
    return <FieldError>Couldn't list Lambda functions: {errorMessage(functions.error)}</FieldError>
  }
  const choices = functions.data.map((f) => ({ value: f.arn, label: f.name }))
  // A function the secret names that isn't listed (another account's, or gone) stays a choice.
  if (value && !choices.some((c) => c.value === value)) {
    choices.unshift({ value, label: value })
  }
  if (choices.length === 0) {
    return (
      <FieldDescription>
        The instance has no Lambda functions; create the rotation function in the Lambda console
        first.
      </FieldDescription>
    )
  }
  return (
    <Select value={value} onValueChange={(next) => onChange((next as string | null) ?? "")}>
      <SelectTrigger aria-label="Rotation function" className="w-full">
        <SelectValue placeholder="Pick a function" />
      </SelectTrigger>
      <SelectContent>
        {choices.map((c) => (
          <SelectItem key={c.value} value={c.value} label={c.label}>
            {c.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
