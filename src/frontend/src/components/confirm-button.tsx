import { type ReactElement, type ReactNode, useState } from "react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

type Props = {
  /** The trigger, e.g. `<Button variant="ghost" aria-label="…" />`. */
  trigger: ReactElement
  children: ReactNode
  title: string
  description: ReactNode
  confirmLabel: string
  /**
   * What the action does, for people and agents. It marks the control
   * `data-agent-confirm`, so the agent bridge leaves it to a person.
   */
  agentConfirm: string
  /** Toast titles on success and failure. */
  done: string
  failed: string
  onConfirm: () => Promise<unknown>
}

/** A button that asks before doing something destructive. */
export function ConfirmButton(props: Props) {
  const [open, setOpen] = useState(false)
  // Set while onConfirm runs (a stop takes seconds), so a second click can't
  // run the action again and the dialog stays open until it settles.
  const [busy, setBusy] = useState(false)
  return (
    <AlertDialog open={open} onOpenChange={(next) => (busy ? undefined : setOpen(next))}>
      <AlertDialogTrigger data-agent-confirm={props.agentConfirm} render={props.trigger}>
        {props.children}
      </AlertDialogTrigger>
      <AlertDialogContent data-agent-confirm={props.agentConfirm}>
        <AlertDialogHeader>
          <AlertDialogTitle>{props.title}</AlertDialogTitle>
          <AlertDialogDescription>{props.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={busy}
            onClick={async () => {
              if (busy) return
              setBusy(true)
              try {
                await props.onConfirm()
                setOpen(false)
                toast.success(props.done)
              } catch (err) {
                toast.error(props.failed, { description: errorMessage(err) })
              } finally {
                setBusy(false)
              }
            }}
          >
            {props.confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
