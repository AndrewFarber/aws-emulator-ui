import { PencilIcon } from "lucide-react"
import { useId, useState } from "react"

import type { LogGroup } from "@/api/cloudwatchlogs/client"
import {
  useLogGroupTags,
  useMetricFilters,
  useSaveLogGroupTags,
  useSetDeletionProtection,
  useTestPattern,
} from "@/api/cloudwatchlogs/queries"
import { type Pair, pairsProblem } from "@/components/pairs"
import { PairsEditor } from "@/components/pairs-editor"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** A group's settings: deletion protection, tags, metric filters, and a pattern tester. */
export function GroupSettings({ instance, group }: { instance: string; group: LogGroup }) {
  return (
    <div className="flex flex-col gap-6">
      <DeletionProtection instance={instance} group={group} />
      <GroupTags instance={instance} arn={group.arn} />
      <MetricFilters instance={instance} group={group.name} />
      <PatternTester instance={instance} />
    </div>
  )
}

function DeletionProtection({ instance, group }: { instance: string; group: LogGroup }) {
  const set = useSetDeletionProtection(instance, group.name)
  async function onChange(enabled: boolean) {
    try {
      await set.mutateAsync(enabled)
    } catch (err) {
      toast.error("Couldn't change deletion protection", { description: errorMessage(err) })
      return
    }
    toast.success(enabled ? "Deletion protection is on" : "Deletion protection is off")
  }
  return (
    <section aria-labelledby="cwl-protection-title" className="flex flex-col gap-1 text-sm">
      <h3 id="cwl-protection-title" className="font-medium">
        Deletion protection
      </h3>
      <div className="flex items-center gap-3">
        <Switch
          aria-label="Deletion protection"
          checked={group.deletionProtection}
          disabled={set.isPending}
          onCheckedChange={(next) => void onChange(next)}
        />
        <span>{group.deletionProtection ? "On: the group can't be deleted" : "Off"}</span>
      </div>
    </section>
  )
}

function GroupTags({ instance, arn }: { instance: string; arn: string }) {
  const tags = useLogGroupTags(instance, arn)
  const save = useSaveLogGroupTags(instance, arn)
  const [editing, setEditing] = useState<Pair[]>()
  const problem = editing && editing.length > 0 ? pairsProblem(editing) : undefined

  async function onSave() {
    if (!editing || !tags.data) return
    try {
      await save.mutateAsync({ saved: tags.data, next: editing })
    } catch (err) {
      toast.error("Couldn't save the tags", { description: errorMessage(err) })
      return
    }
    toast.success("Saved the tags")
    setEditing(undefined)
  }

  return (
    <section aria-labelledby="cwl-tags-title" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 id="cwl-tags-title" className="text-sm font-medium">
          Tags
        </h3>
        {editing === undefined ? (
          <Button
            variant="outline"
            size="sm"
            disabled={!tags.data}
            onClick={() => setEditing(tags.data)}
          >
            <PencilIcon data-icon="inline-start" />
            Edit tags
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setEditing(undefined)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={problem !== undefined || save.isPending}
              onClick={() => void onSave()}
            >
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        )}
      </div>
      {tags.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t list tags</AlertTitle>
          <AlertDescription>{errorMessage(tags.error)}</AlertDescription>
        </Alert>
      )}
      {editing !== undefined ? (
        <>
          <PairsEditor pairs={editing} onChange={setEditing} what="tag" />
          {problem && <p className="text-sm text-destructive">{problem}</p>}
        </>
      ) : tags.data?.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tags.</p>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
          {tags.data?.map((tag) => (
            <div key={tag.key} className="contents">
              <dt className="font-mono text-xs">{tag.key}</dt>
              <dd className="font-mono text-xs break-all">{tag.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}

function MetricFilters({ instance, group }: { instance: string; group: string }) {
  const filters = useMetricFilters(instance, group)
  return (
    <section aria-labelledby="cwl-metric-filters-title" className="flex flex-col gap-2 text-sm">
      <h3 id="cwl-metric-filters-title" className="font-medium">
        Metric filters
      </h3>
      {filters.isError && <p className="text-destructive">{errorMessage(filters.error)}</p>}
      {filters.data?.length === 0 && (
        <p className="text-muted-foreground">None: no metric counts this group&apos;s events.</p>
      )}
      {filters.data && filters.data.length > 0 && (
        <ul className="flex flex-col gap-1">
          {filters.data.map((f) => (
            <li key={f.name}>
              <span className="font-medium">{f.name}</span>{" "}
              <code className="font-mono text-xs">{f.pattern || "(every event)"}</code>
              <span className="text-muted-foreground"> → {f.metrics.join(", ")}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Tests a filter pattern against sample lines (TestMetricFilter), as AWS's metric filter wizard does. */
function PatternTester({ instance }: { instance: string }) {
  const [pattern, setPattern] = useState("ERROR")
  const [sample, setSample] = useState(
    'ERROR 404 not found\nINFO ok\n{"level":"ERROR","latency":1200}',
  )
  const test = useTestPattern(instance)
  const patternId = useId()
  const sampleId = useId()
  const lines = sample.split("\n").filter((line) => line !== "")

  return (
    <section aria-labelledby="cwl-tester-title" className="flex flex-col gap-2">
      <h3 id="cwl-tester-title" className="text-sm font-medium">
        Test a pattern
      </h3>
      <Field className="max-w-md">
        <FieldLabel htmlFor={patternId}>Pattern</FieldLabel>
        <Input
          id={patternId}
          spellCheck={false}
          value={pattern}
          onValueChange={(next) => {
            setPattern(next)
            test.reset()
          }}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={sampleId}>Sample lines</FieldLabel>
        <Textarea
          id={sampleId}
          spellCheck={false}
          className="min-h-20 font-mono text-xs"
          value={sample}
          onChange={(e) => {
            setSample(e.target.value)
            test.reset()
          }}
        />
        <FieldDescription>One event per line.</FieldDescription>
      </Field>
      <div>
        <Button
          variant="outline"
          disabled={lines.length === 0 || test.isPending}
          onClick={() => test.mutate({ pattern, lines })}
        >
          Test pattern
        </Button>
      </div>
      {test.isError && <p className="text-sm text-destructive">{errorMessage(test.error)}</p>}
      {test.data && (
        <p role="status" className="text-sm">
          {test.data.length === 0
            ? "Matches none of the lines."
            : `Matches ${test.data.map((m) => `line ${m.line}`).join(", ")}.`}
        </p>
      )}
    </section>
  )
}
