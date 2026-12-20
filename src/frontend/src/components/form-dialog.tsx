import { type ComponentProps, type FormEvent, type ReactNode, useState } from "react"

import { failureText } from "@/components/call-failure"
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
import { FieldError } from "@/components/ui/field"

/** What a form dialog reads of the mutation it runs: TanStack's own members. */
type DialogMutation = { isPending: boolean; isError: boolean; error: unknown; reset: () => void }

/**
 * A dialog holding a form, as every console's create and edit dialogs work:
 * opening or closing it resets the form (onOpen, onClose) and the mutation's
 * last outcome; submitting runs save, then closes on success, or stays open
 * with the error under the form. holdWhilePending keeps it open while a save
 * runs, for saves that take long enough to be worth waiting for.
 */
export function useFormDialog({
  mutation,
  onOpen,
  onClose,
  holdWhilePending = false,
}: {
  mutation: DialogMutation
  onOpen?: () => void
  onClose?: () => void
  holdWhilePending?: boolean
}) {
  const [open, setOpen] = useState(false)

  function onOpenChange(next: boolean) {
    if (!next && holdWhilePending && mutation.isPending) return
    setOpen(next)
    if (next) onOpen?.()
    else onClose?.()
    mutation.reset()
  }

  /** The form's submit handler: runs save, and closes the dialog unless it throws. */
  function submit(save: () => Promise<unknown>) {
    return async (e: FormEvent) => {
      e.preventDefault()
      try {
        await save()
      } catch {
        return // shown under the form
      }
      onOpenChange(false)
    }
  }

  return { open, onOpenChange, submit }
}

export type FormDialogState = ReturnType<typeof useFormDialog>

/**
 * The usual form dialog: a trigger, a title (and description), the form's
 * fields, the mutation's error under them, and one submit button that says
 * what it's doing while the save runs.
 */
export function FormDialog({
  dialog,
  trigger,
  triggerRender = <Button />,
  title,
  description,
  mutation,
  onSubmit,
  submitLabel,
  pendingLabel,
  disabled = false,
  contentClassName,
  children,
}: {
  dialog: FormDialogState
  /** The trigger's contents: its icon and label. */
  trigger: ReactNode
  /** The element the trigger renders as; a plain button unless given. */
  triggerRender?: ComponentProps<typeof DialogTrigger>["render"]
  title: ReactNode
  description?: ReactNode
  mutation: DialogMutation
  /** Saves the form; throwing keeps the dialog open with the error shown. */
  onSubmit: () => Promise<unknown>
  submitLabel: string
  pendingLabel: string
  /** Whether the form can't be sent yet; it can't while a save runs, either way. */
  disabled?: boolean
  contentClassName?: string
  /** The form's fields. */
  children: ReactNode
}) {
  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogTrigger render={triggerRender}>{trigger}</DialogTrigger>
      <DialogContent className={contentClassName}>
        <form onSubmit={dialog.submit(onSubmit)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description !== undefined && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          {children}
          {mutation.isError && <FieldError>{failureText(mutation.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={disabled || mutation.isPending}>
              {mutation.isPending ? pendingLabel : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
