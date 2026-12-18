import { PlusIcon } from "lucide-react"
import { useState } from "react"

import type { Dimension } from "@/api/cloudwatch/client"
import { useCreateAlarm } from "@/api/cloudwatch/queries"
import { useTopics } from "@/api/sns/queries"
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { DimensionRows, namedDimensions } from "./dimension-rows"
import { comparisons, missingDataTreatments, periods, statistics } from "./format"

/** The topic select's value for "no action". */
const noTopic = "none"

/** The comparisons as people read them. */
const comparisonLabels: Record<string, string> = {
  GreaterThanThreshold: "Greater than (>)",
  GreaterThanOrEqualToThreshold: "Greater than or equal to (≥)",
  LessThanThreshold: "Less than (<)",
  LessThanOrEqualToThreshold: "Less than or equal to (≤)",
}

/**
 * Creates a metric alarm on one metric. Its alarm action, when picked, is an
 * SNS topic of the instance, notified each time the alarm enters ALARM.
 */
export function CreateAlarmDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (name: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [namespace, setNamespace] = useState("")
  const [metricName, setMetricName] = useState("")
  const [dimensions, setDimensions] = useState<Dimension[]>([])
  const [statistic, setStatistic] = useState<string>("Average")
  const [period, setPeriod] = useState("60")
  const [comparison, setComparison] = useState<string>("GreaterThanThreshold")
  const [threshold, setThreshold] = useState("")
  const [evaluationPeriods, setEvaluationPeriods] = useState("1")
  const [treatMissingData, setTreatMissingData] = useState<string>("missing")
  const [topicArn, setTopicArn] = useState(noTopic)
  const create = useCreateAlarm(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setNamespace("")
      setMetricName("")
      setDimensions([])
      setStatistic("Average")
      setPeriod("60")
      setComparison("GreaterThanThreshold")
      setThreshold("")
      setEvaluationPeriods("1")
      setTreatMissingData("missing")
      setTopicArn(noTopic)
      create.reset()
    }
  }

  const ready =
    name.trim() !== "" &&
    namespace.trim() !== "" &&
    metricName.trim() !== "" &&
    threshold.trim() !== "" &&
    Number(evaluationPeriods) >= 1

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const alarm = name.trim()
    try {
      await create.mutateAsync({
        name: alarm,
        metric: {
          namespace: namespace.trim(),
          name: metricName.trim(),
          dimensions: namedDimensions(dimensions),
        },
        statistic,
        period: Number(period),
        comparison,
        threshold: Number(threshold),
        evaluationPeriods: Number(evaluationPeriods),
        treatMissingData,
        alarmActions: topicArn === noTopic ? [] : [topicArn],
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Created alarm "${alarm}"`)
    onOpenChange(false)
    onCreated(alarm)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create alarm
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create alarm</DialogTitle>
            <DialogDescription>
              Watches one metric, in {instance} only; nothing reaches real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="alarm-name">Alarm name</FieldLabel>
            <Input
              id="alarm-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field>
              <FieldLabel htmlFor="alarm-namespace">Namespace</FieldLabel>
              <Input
                id="alarm-namespace"
                autoComplete="off"
                spellCheck={false}
                required
                placeholder="e.g. MyApp"
                value={namespace}
                onValueChange={(value) => setNamespace(value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="alarm-metric">Metric name</FieldLabel>
              <Input
                id="alarm-metric"
                autoComplete="off"
                spellCheck={false}
                required
                placeholder="e.g. Errors"
                value={metricName}
                onValueChange={(value) => setMetricName(value)}
              />
            </Field>
          </div>
          <DimensionRows dimensions={dimensions} onChange={setDimensions} />
          <div className="grid grid-cols-2 gap-3">
            <Field>
              <FieldLabel>Statistic</FieldLabel>
              <Select value={statistic} onValueChange={(next) => setStatistic(next ?? "Average")}>
                <SelectTrigger aria-label="Statistic" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {statistics.map((s) => (
                    <SelectItem key={s} value={s} label={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel>Period</FieldLabel>
              <Select value={period} onValueChange={(next) => setPeriod(next ?? "60")}>
                <SelectTrigger aria-label="Period" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {periods.map((p) => (
                    <SelectItem key={p.seconds} value={String(p.seconds)} label={p.label}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field>
              <FieldLabel>Condition</FieldLabel>
              <Select
                value={comparison}
                onValueChange={(next) => setComparison(next ?? "GreaterThanThreshold")}
              >
                <SelectTrigger aria-label="Condition" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {comparisons.map((c) => (
                    <SelectItem key={c.value} value={c.value} label={comparisonLabels[c.value]}>
                      {comparisonLabels[c.value]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="alarm-threshold">Threshold</FieldLabel>
              <Input
                id="alarm-threshold"
                type="number"
                step="any"
                required
                value={threshold}
                onValueChange={(value) => setThreshold(value)}
              />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="alarm-evaluation-periods">Evaluation periods</FieldLabel>
            <Input
              id="alarm-evaluation-periods"
              type="number"
              min={1}
              step={1}
              required
              className="w-32"
              value={evaluationPeriods}
              onValueChange={(value) => setEvaluationPeriods(value)}
            />
            <FieldDescription>
              How many periods in a row must breach the threshold before the alarm fires.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel>Missing data</FieldLabel>
            <Select
              value={treatMissingData}
              onValueChange={(next) => setTreatMissingData(next ?? "missing")}
            >
              <SelectTrigger aria-label="Missing data" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {missingDataTreatments.map((t) => (
                  <SelectItem key={t.value} value={t.value} label={t.label}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <TopicField instance={instance} topicArn={topicArn} onTopicArn={setTopicArn} />
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!ready || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Picks the SNS topic the alarm notifies when it enters ALARM, or none. */
function TopicField(props: {
  instance: string
  topicArn: string
  onTopicArn: (arn: string) => void
}) {
  const topics = useTopics(props.instance)
  const all = topics.data ?? []

  return (
    <Field>
      <FieldLabel>Alarm action</FieldLabel>
      <Select value={props.topicArn} onValueChange={(next) => props.onTopicArn(next ?? noTopic)}>
        <SelectTrigger aria-label="Alarm action" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={noTopic} label="None">
            None
          </SelectItem>
          {all.map((t) => (
            <SelectItem key={t.arn} value={t.arn} label={t.name}>
              {t.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldDescription>
        {topics.isSuccess && all.length === 0
          ? `No topics in ${props.instance}; create one on the SNS page.`
          : "The topic gets a notification each time the alarm enters ALARM."}
      </FieldDescription>
      {topics.isError && <FieldError>{errorMessage(topics.error)}</FieldError>}
    </Field>
  )
}
