import { PlusIcon } from "lucide-react"
import { useState } from "react"
import type { Dimension } from "@/api/cloudwatch/client"
import { useCreateAlarm } from "@/api/cloudwatch/queries"
import { useTopics } from "@/api/sns/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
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
import { whereText } from "@/lib/region-choice"
import { DimensionRows, namedDimensions } from "./dimension-rows"
import { comparisons, missingDataTreatments, periods, statistics } from "./format"

/** The topic select's value for "no action". */
const noTopic = "none"

/**
 * Creates a metric alarm on one metric. Its alarm action, when picked, is an
 * SNS topic of the instance, notified each time the alarm enters ALARM.
 */
export function CreateAlarmDialog({
  where,
  onCreated,
}: {
  where: RegionParams
  onCreated: (name: string) => void
}) {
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
  const create = useCreateAlarm(where)

  const dialog = useFormDialog({
    mutation: create,
    onClose: () => {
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
    },
  })

  const ready =
    name.trim() !== "" &&
    namespace.trim() !== "" &&
    metricName.trim() !== "" &&
    threshold.trim() !== "" &&
    Number(evaluationPeriods) >= 1

  async function save() {
    const alarm = name.trim()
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
    toast.success(`Created alarm "${alarm}"`)
    onCreated(alarm)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Create alarm
        </>
      }
      title="Create alarm"
      description={<>Watches one metric, in {whereText(where)} only; nothing reaches real AWS.</>}
      mutation={create}
      onSubmit={save}
      submitLabel="Create"
      pendingLabel="Creating…"
      disabled={!ready}
      contentClassName="max-h-[90vh] overflow-y-auto sm:max-w-lg"
    >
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
                <SelectItem key={c.value} value={c.value} label={c.label}>
                  {c.label}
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
      <TopicField where={where} topicArn={topicArn} onTopicArn={setTopicArn} />
    </FormDialog>
  )
}

/** Picks the SNS topic the alarm notifies when it enters ALARM, or none. */
function TopicField(props: {
  where: RegionParams
  topicArn: string
  onTopicArn: (arn: string) => void
}) {
  const topics = useTopics(props.where)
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
          ? `No topics in ${whereText(props.where)}; create one on the SNS page.`
          : "The topic gets a notification each time the alarm enters ALARM."}
      </FieldDescription>
      {topics.isError && <FieldError>{errorMessage(topics.error)}</FieldError>}
    </Field>
  )
}
