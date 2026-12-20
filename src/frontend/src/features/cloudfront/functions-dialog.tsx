import { useState } from "react"

import {
  type DistributionFunctionAssociation,
  type DistributionFunctionEvent,
  distributionFunctionEvents,
} from "@/api/cloudfront/client"
import { useDistributionLiveFunctions, useSetDistributionFunctions } from "@/api/cloudfront/queries"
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** The select's value for "no function on this event". */
const noFunction = "none"

/** A function's name: the last part of its ARN (arn:aws:cloudfront::<account>:function/<name>). */
export function functionName(arn: string): string {
  return arn.slice(arn.lastIndexOf("/") + 1)
}

/** The function ARN picked for each event, or noFunction. */
type Picks = Record<DistributionFunctionEvent, string>

/** What the selects start at: the functions the behavior runs now. */
function currentPicks(current: DistributionFunctionAssociation[]): Picks {
  const picks: Picks = { "viewer-request": noFunction, "viewer-response": noFunction }
  for (const event of distributionFunctionEvents) {
    const association = current.find((f) => f.event === event)
    picks[event] = association?.functionArn ?? noFunction
  }
  return picks
}

/**
 * Attaches or detaches a CloudFront Function on the default cache behavior's
 * viewer-request and viewer-response events. Only LIVE functions are offered:
 * that's the stage a distribution runs.
 */
export function FunctionsDialog({
  instance,
  distributionId,
  current,
}: {
  instance: string
  distributionId: string
  current: DistributionFunctionAssociation[]
}) {
  const [open, setOpen] = useState(false)
  const [picks, setPicks] = useState<Picks>(() => currentPicks(current))
  const functions = useDistributionLiveFunctions(instance)
  const save = useSetDistributionFunctions(instance, distributionId)

  function onOpenChange(next: boolean) {
    if (!next && save.isPending) return
    setOpen(next)
    // Start from what the behavior runs now each time it opens.
    setPicks(currentPicks(current))
    save.reset()
  }

  // The LIVE functions, plus any the behavior runs that isn't listed (deleted since).
  const options = (functions.data ?? []).map((f) => ({ arn: f.arn, name: f.name }))
  for (const association of current) {
    if (!options.some((o) => o.arn === association.functionArn)) {
      options.push({ arn: association.functionArn, name: functionName(association.functionArn) })
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const chosen = distributionFunctionEvents.filter((event) => picks[event] !== noFunction)
    const associations = chosen.map((event) => ({ event, functionArn: picks[event] }))
    try {
      await save.mutateAsync(associations)
    } catch {
      return // shown under the form
    }
    toast.success(`Saved the functions of distribution ${distributionId}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>Edit functions</DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Functions of the default cache behavior</DialogTitle>
            <DialogDescription>
              A CloudFront Function runs on each viewer request before the cache is read, or on each
              response before it reaches the viewer.
            </DialogDescription>
          </DialogHeader>
          {distributionFunctionEvents.map((event) => (
            <Field key={event}>
              <FieldLabel>{event}</FieldLabel>
              <Select
                value={picks[event]}
                onValueChange={(next) => setPicks({ ...picks, [event]: next ?? noFunction })}
              >
                <SelectTrigger aria-label={`Function on ${event}`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={noFunction} label="None">
                    None
                  </SelectItem>
                  {options.map((option) => (
                    <SelectItem key={option.arn} value={option.arn} label={option.name}>
                      {option.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ))}
          {functions.isSuccess && functions.data.length === 0 && (
            <FieldDescription>
              No published functions in {instance}. Create one on the Functions page and publish it
              to LIVE.
            </FieldDescription>
          )}
          {functions.isError && <FieldError>{errorMessage(functions.error)}</FieldError>}
          {save.isError && <FieldError>{errorMessage(save.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
