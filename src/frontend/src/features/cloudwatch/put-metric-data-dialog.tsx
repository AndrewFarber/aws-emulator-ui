import { PlusIcon } from "lucide-react"
import { useState } from "react"
import type { Dimension, Metric } from "@/api/cloudwatch/client"
import { usePutMetricData } from "@/api/cloudwatch/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "@/components/ui/toast"
import { whereText } from "@/lib/region-choice"
import { DimensionRows, namedDimensions } from "./dimension-rows"
import { units } from "./format"

/**
 * Adds one datapoint, timestamped now, to a metric; a metric that doesn't
 * exist yet is created by it. Starts from the selected metric, when there is one.
 */
export function PutMetricDataDialog({
  where,
  selected,
  onPut,
}: {
  where: RegionParams
  selected?: Metric
  onPut: (metric: Metric) => void
}) {
  const [namespace, setNamespace] = useState("")
  const [metricName, setMetricName] = useState("")
  const [dimensions, setDimensions] = useState<Dimension[]>([])
  const [value, setValue] = useState("")
  const [unit, setUnit] = useState<string>("None")
  const put = usePutMetricData(where)

  const dialog = useFormDialog({
    mutation: put,
    onOpen: () => {
      // Prefill from the selected metric, so adding datapoints to it is quick.
      setNamespace(selected?.namespace ?? "")
      setMetricName(selected?.name ?? "")
      setDimensions(selected?.dimensions ?? [])
    },
    onClose: () => {
      setValue("")
      setUnit("None")
    },
  })

  const ready = namespace.trim() !== "" && metricName.trim() !== "" && value.trim() !== ""

  async function save() {
    const metric = {
      namespace: namespace.trim(),
      name: metricName.trim(),
      dimensions: namedDimensions(dimensions),
    }
    await put.mutateAsync({ metric, value: Number(value), unit })
    toast.success(`Put a datapoint to ${metric.namespace} / ${metric.name}`)
    onPut(metric)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Put metric data
        </>
      }
      title="Put metric data"
      description={
        <>
          Adds one datapoint, timestamped now, in {whereText(where)} only; nothing reaches real AWS.
        </>
      }
      mutation={put}
      onSubmit={save}
      submitLabel="Put datapoint"
      pendingLabel="Putting…"
      disabled={!ready}
      contentClassName="max-h-[90vh] overflow-y-auto sm:max-w-lg"
    >
      <div className="grid grid-cols-2 gap-3">
        <Field>
          <FieldLabel htmlFor="datapoint-namespace">Namespace</FieldLabel>
          <Input
            id="datapoint-namespace"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            required
            placeholder="e.g. MyApp"
            value={namespace}
            onValueChange={(next) => setNamespace(next)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="datapoint-metric">Metric name</FieldLabel>
          <Input
            id="datapoint-metric"
            autoComplete="off"
            spellCheck={false}
            required
            placeholder="e.g. Errors"
            value={metricName}
            onValueChange={(next) => setMetricName(next)}
          />
        </Field>
      </div>
      <FieldDescription>
        Namespaces starting with &quot;AWS/&quot; are reserved for AWS&apos;s own metrics.
      </FieldDescription>
      <DimensionRows dimensions={dimensions} onChange={setDimensions} />
      <div className="grid grid-cols-2 gap-3">
        <Field>
          <FieldLabel htmlFor="datapoint-value">Value</FieldLabel>
          <Input
            id="datapoint-value"
            type="number"
            step="any"
            required
            value={value}
            onValueChange={(next) => setValue(next)}
          />
        </Field>
        <Field>
          <FieldLabel>Unit</FieldLabel>
          <Select value={unit} onValueChange={(next) => setUnit(next ?? "None")}>
            <SelectTrigger aria-label="Unit" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {units.map((u) => (
                <SelectItem key={u} value={u} label={u}>
                  {u}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
    </FormDialog>
  )
}
