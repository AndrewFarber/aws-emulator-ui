import { SettingsIcon } from "lucide-react"
import { useState } from "react"
import type { QueueSettings } from "@/api/sqs/client"
import { useSaveSettings } from "@/api/sqs/queries"
import { type SettingsForm, settingsForm, settingsProblems } from "@/api/sqs/settings"
import type { RegionParams } from "@/api/types"
import { useFormDialog } from "@/components/form-dialog"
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
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { SettingsFields } from "./settings-fields"

/**
 * Edits a queue's settings, starting from what it has: Save sends only what
 * changed (SetQueueAttributes). Its type, FIFO or standard, can't change.
 */
export function EditSettingsDialog({
  where,
  queue,
  url,
  settings,
}: {
  where: RegionParams
  queue: string
  url: string
  settings: QueueSettings
}) {
  const [saved, setSaved] = useState<SettingsForm>(() => settingsForm(settings))
  const [form, setForm] = useState<SettingsForm>(saved)
  const save = useSaveSettings(where, url, settings.fifo)

  // Each opening starts from the queue's settings as they are now.
  const dialog = useFormDialog({
    mutation: save,
    onOpen: () => {
      const current = settingsForm(settings)
      setSaved(current)
      setForm(current)
    },
  })

  const problems = settingsProblems(form, saved)
  const changed = JSON.stringify(form) !== JSON.stringify(saved)

  async function saveForm() {
    await save.mutateAsync({ saved, next: form })
    toast.success(`Saved the settings of ${queue}`)
  }

  return (
    <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <SettingsIcon data-icon="inline-start" />
        Edit settings
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={dialog.submit(saveForm)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Edit the settings of {queue}</DialogTitle>
            <DialogDescription>
              Only what you change is sent. A {settings.fifo ? "FIFO" : "standard"} queue stays one.
            </DialogDescription>
          </DialogHeader>
          <SettingsFields
            where={where}
            queue={queue}
            fifo={settings.fifo}
            form={form}
            onChange={setForm}
            problems={problems}
            placeholders={false}
            policies
          />
          {save.isError && <FieldError>{errorMessage(save.error)}</FieldError>}
          <DialogFooter>
            <Button
              type="submit"
              disabled={!changed || Object.keys(problems).length > 0 || save.isPending}
            >
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
