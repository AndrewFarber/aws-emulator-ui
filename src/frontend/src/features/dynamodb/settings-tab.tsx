import { EraserIcon } from "lucide-react"
import { useState } from "react"
import { billingLabel, keyNames, type Table } from "@/api/dynamodb/map"
import {
  useDeleteMatching,
  usePointInTimeRecovery,
  useTimeToLive,
  useUpdateDeletionProtection,
  useUpdatePointInTimeRecovery,
  useUpdateStream,
  useUpdateTimeToLive,
} from "@/api/dynamodb/queries"
import type { RegionParams } from "@/api/types"
import { ConfirmButton } from "@/components/confirm-button"
import { CopyButton } from "@/components/copy-button"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { itemsLabel } from "./item-grid"

/**
 * A table's settings a person changes while testing: time to live (with the
 * expired items this release keeps), its stream, point-in-time recovery and
 * deletion protection; capacity shows as it is.
 */
export function SettingsTab({ where, table }: { where: RegionParams; table: Table }) {
  const deletionProtection = useUpdateDeletionProtection(where, table.name)
  return (
    <div className="flex flex-col gap-6">
      <TimeToLiveSection where={where} table={table} />
      <StreamSection where={where} table={table} />
      <ToggleSection
        title="Deletion protection"
        description="While it's on, DeleteTable is refused."
        checked={table.deletionProtection}
        mutation={deletionProtection}
      />
      <PointInTimeRecoverySection where={where} table={table} />
      <section aria-labelledby="capacity-title" className="flex flex-col gap-1">
        <h2 id="capacity-title" className="font-medium">
          Capacity
        </h2>
        <p className="text-sm">
          {billingLabel(table.billingMode)}
          {table.readCapacity !== undefined &&
            `: ${table.readCapacity} read and ${table.writeCapacity} write capacity units`}
          .
        </p>
      </section>
    </div>
  )
}

function TimeToLiveSection({ where, table }: { where: RegionParams; table: Table }) {
  const ttl = useTimeToLive(where, table.name)
  const update = useUpdateTimeToLive(where, table.name)
  const sweep = useDeleteMatching(where, table.name)
  const [attribute, setAttribute] = useState("ttl")

  if (ttl.isPending) return <Skeleton className="h-20" />
  const on = ttl.data?.attribute
  return (
    <section aria-labelledby="ttl-title" className="flex flex-col gap-2">
      <h2 id="ttl-title" className="font-medium">
        Time to live
      </h2>
      {ttl.isError && <FieldError>{errorMessage(ttl.error)}</FieldError>}
      {on ? (
        <>
          <p className="text-sm">
            On ({ttl.data?.status}): an item expires once its <code>{on}</code> attribute, in epoch
            seconds, is past. DynamoDB deletes expired items within a few days; this release never
            does, so the Items tab marks them.
          </p>
          <div className="flex flex-wrap gap-2">
            <ConfirmButton
              trigger={<Button variant="outline" size="sm" />}
              title="Delete the expired items?"
              description={`Every item whose ${on} is before now is deleted, as DynamoDB would.`}
              confirmLabel="Delete"
              agentConfirm={`Deletes the expired items of table ${table.name}`}
              done="Deleted the expired items"
              failed="Couldn't delete the expired items"
              onConfirm={async () => {
                const n = await sweep.mutateAsync({
                  keyNames: keyNames(table.keys),
                  filter: {
                    FilterExpression: "#ttl < :now",
                    ExpressionAttributeNames: { "#ttl": on },
                    ExpressionAttributeValues: {
                      ":now": { N: String(Math.floor(Date.now() / 1000)) },
                    },
                  },
                })
                toast.success(`${itemsLabel(n)} deleted, every one expired`)
              }}
            >
              <EraserIcon data-icon="inline-start" />
              Delete expired items now
            </ConfirmButton>
            <Button
              variant="outline"
              size="sm"
              disabled={update.isPending}
              onClick={() => update.mutate({ attribute: on, enabled: false })}
            >
              Turn off
            </Button>
          </div>
        </>
      ) : (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            update.mutate({ attribute: attribute.trim(), enabled: true })
          }}
        >
          <Field className="w-56">
            <FieldLabel htmlFor="ttl-attribute">Attribute</FieldLabel>
            <Input
              id="ttl-attribute"
              autoComplete="off"
              spellCheck={false}
              value={attribute}
              onValueChange={(value) => setAttribute(value)}
            />
            <FieldDescription>Off. Each item&apos;s expiry, in epoch seconds.</FieldDescription>
          </Field>
          <Button type="submit" size="sm" disabled={attribute.trim() === "" || update.isPending}>
            Turn on
          </Button>
        </form>
      )}
      {update.isError && <FieldError>{errorMessage(update.error)}</FieldError>}
    </section>
  )
}

function StreamSection({ where, table }: { where: RegionParams; table: Table }) {
  const update = useUpdateStream(where, table.name)
  return (
    <section aria-labelledby="stream-title" className="flex flex-col gap-2">
      <h2 id="stream-title" className="font-medium">
        Stream
      </h2>
      <div className="flex items-center gap-3 text-sm">
        <Switch
          aria-label="Stream"
          checked={table.streamViewType !== undefined}
          disabled={update.isPending}
          onCheckedChange={(enabled) => update.mutate(enabled)}
        />
        <span>
          {table.streamViewType
            ? `On: ${table.streamViewType}. Lambda functions read it through an event source mapping.`
            : "Off. Turned on here, it records new and old images of every change."}
        </span>
      </div>
      {table.streamArn && (
        <div className="flex min-w-0 items-center gap-1">
          <p className="truncate font-mono text-xs text-muted-foreground">{table.streamArn}</p>
          <CopyButton text={table.streamArn} what="stream ARN" />
        </div>
      )}
      {update.isError && <FieldError>{errorMessage(update.error)}</FieldError>}
    </section>
  )
}

function PointInTimeRecoverySection({ where, table }: { where: RegionParams; table: Table }) {
  const pitr = usePointInTimeRecovery(where, table.name)
  const update = useUpdatePointInTimeRecovery(where, table.name)
  if (pitr.isPending) return <Skeleton className="h-12" />
  return (
    <ToggleSection
      title="Point-in-time recovery"
      description="Continuous backups, which RestoreTableToPointInTime restores from."
      checked={pitr.data ?? false}
      mutation={update}
      problem={pitr.isError ? errorMessage(pitr.error) : undefined}
    />
  )
}

function ToggleSection({
  title,
  description,
  checked,
  mutation,
  problem,
}: {
  title: string
  description: string
  checked: boolean
  mutation: { mutate: (on: boolean) => void; isPending: boolean; isError: boolean; error: unknown }
  problem?: string
}) {
  const id = title.toLowerCase().replaceAll(" ", "-")
  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-2">
      <h2 id={`${id}-title`} className="font-medium">
        {title}
      </h2>
      <div className="flex items-center gap-3 text-sm">
        <Switch
          aria-label={title}
          checked={checked}
          disabled={mutation.isPending}
          onCheckedChange={(on) => mutation.mutate(on)}
        />
        <span>
          {checked ? "On" : "Off"}. {description}
        </span>
      </div>
      {problem && <FieldError>{problem}</FieldError>}
      {mutation.isError && <FieldError>{errorMessage(mutation.error)}</FieldError>}
    </section>
  )
}
