import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { type SesSuppressionReason, sesSuppressionReasons } from "@/api/ses/client"
import { usePutSesSuppressedDestination } from "@/api/ses/queries"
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
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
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

/** How the form names each suppression reason. */
const reasonLabels: Record<SesSuppressionReason, string> = {
  BOUNCE: "Bounce",
  COMPLAINT: "Complaint",
}

/** Adds an address to the account's suppression list, so SES won't send to it. */
export function SuppressAddressDialog({ instance }: { instance: string }) {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState("")
  const [reason, setReason] = useState<SesSuppressionReason>("BOUNCE")
  const put = usePutSesSuppressedDestination(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setEmail("")
      setReason("BOUNCE")
      put.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await put.mutateAsync({ email: email.trim(), reason })
    } catch {
      return // shown under the form
    }
    toast.success(`Suppressed ${email.trim()}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <PlusIcon data-icon="inline-start" />
        Suppress address
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Suppress address</DialogTitle>
            <DialogDescription>
              SES drops email to a suppressed address instead of sending it. In {instance} only.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="suppress-email">Email address</FieldLabel>
            <Input
              id="suppress-email"
              type="email"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={email}
              onValueChange={(value) => setEmail(value)}
            />
          </Field>
          <Field>
            <FieldLabel>Reason</FieldLabel>
            <Select
              value={reason}
              onValueChange={(next) => setReason((next as SesSuppressionReason | null) ?? "BOUNCE")}
            >
              <SelectTrigger aria-label="Reason" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {sesSuppressionReasons.map((r) => (
                  <SelectItem key={r} value={r} label={reasonLabels[r]}>
                    {reasonLabels[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {put.isError && <FieldError>{errorMessage(put.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={email.trim() === "" || put.isPending}>
              {put.isPending ? "Suppressing…" : "Suppress"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
