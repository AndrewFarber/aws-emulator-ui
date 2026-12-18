import { SirenIcon } from "lucide-react"
import { useState } from "react"

import type { AlarmState } from "@/api/cloudwatch/client"
import { useSetAlarmState } from "@/api/cloudwatch/queries"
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

/** The states this dialog sets. */
const states = [
  { value: "ALARM", label: "ALARM" },
  { value: "OK", label: "OK" },
] as const

/**
 * Sets an alarm's state by hand with SetAlarmState: a demo and testing tool.
 * The alarm's actions run as for a real change, and its next evaluation sets
 * the state back from its metric.
 */
export function SetStateDialog({ instance, alarm }: { instance: string; alarm: string }) {
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<AlarmState>("ALARM")
  const [reason, setReason] = useState("Set by hand from Slipwork")
  const set = useSetAlarmState(instance, alarm)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setState("ALARM")
      setReason("Set by hand from Slipwork")
      set.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await set.mutateAsync({ state, reason: reason.trim() })
    } catch {
      return // shown under the form
    }
    toast.success(`Set alarm "${alarm}" to ${state}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <SirenIcon data-icon="inline-start" />
        Set state
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Set the state of {alarm}</DialogTitle>
            <DialogDescription>
              A demo tool: it changes the state without any datapoints, and the alarm&apos;s actions
              run as for a real change. The next evaluation of its metric sets it back.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel>New state</FieldLabel>
            <Select
              value={state}
              onValueChange={(next) => setState((next as AlarmState | null) ?? "ALARM")}
            >
              <SelectTrigger aria-label="New state" className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {states.map((s) => (
                  <SelectItem key={s.value} value={s.value} label={s.label}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field data-invalid={set.isError || undefined}>
            <FieldLabel htmlFor="alarm-state-reason">Reason</FieldLabel>
            <Input
              id="alarm-state-reason"
              autoComplete="off"
              required
              value={reason}
              onValueChange={(value) => setReason(value)}
            />
            <FieldDescription>
              Shown as the state&apos;s reason and in notifications.
            </FieldDescription>
            {set.isError && <FieldError>{errorMessage(set.error)}</FieldError>}
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={!reason.trim() || set.isPending}>
              {set.isPending ? "Setting…" : "Set state"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
