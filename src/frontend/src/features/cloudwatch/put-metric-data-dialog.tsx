import { PlusIcon } from "lucide-react"
import { useState } from "react"

import type { Dimension, Metric } from "@/api/cloudwatch/client"
import { usePutMetricData } from "@/api/cloudwatch/queries"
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
import { units } from "./format"

/**
 * Adds one datapoint, timestamped now, to a metric; a metric that doesn't
 * exist yet is created by it. Starts from the selected metric, when there is one.
 */
export function PutMetricDataDialog({
  instance,
  selected,
  onPut,
}: {
  instance: string
  selected?: Metric
  onPut: (metric: Metric) => void
}) {
  const [open, setOpen] = useState(false)
  const [namespace, setNamespace] = useState("")
  const [metricName, setMetricName] = useState("")
  const [dimensions, setDimensions] = useState<Dimension[]>([])
  const [value, setValue] = useState("")
  const [unit, setUnit] = useState<string>("None")
  const put = usePutMetricData(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      // Prefill from the selected metric, so adding datapoints to it is quick.
      setNamespace(selected?.namespace ?? "")
      setMetricName(selected?.name ?? "")
      setDimensions(selected?.dimensions ?? [])
    } else {
      setValue("")
      setUnit("None")
      put.reset()
    }
  }

  const ready = namespace.trim() !== "" && metricName.trim() !== "" && value.trim() !== ""

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const metric = {
      namespace: namespace.trim(),
      name: metricName.trim(),
      dimensions: namedDimensions(dimensions),
    }
    try {
      await put.mutateAsync({ metric, value: Number(value), unit })
    } catch {
      return // shown under the form
    }
    toast.success(`Put a datapoint to ${metric.namespace} / ${metric.name}`)
    onOpenChange(false)
    onPut(metric)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Put metric data
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Put metric data</DialogTitle>
            <DialogDescription>
              Adds one datapoint, timestamped now, in {instance} only; nothing reaches real AWS.
            </DialogDescription>
          </DialogHeader>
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
          {put.isError && <FieldError>{errorMessage(put.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!ready || put.isPending}>
              {put.isPending ? "Putting…" : "Put datapoint"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
