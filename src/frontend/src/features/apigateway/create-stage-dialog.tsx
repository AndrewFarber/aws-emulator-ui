import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { apiDefaultStage } from "@/api/apigateway/client"
import { useCreateApiStage } from "@/api/apigateway/queries"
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
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/**
 * Creates a stage. It suggests $default while the API has none, and
 * deploying on its own, so changes are served at once.
 */
export function CreateStageDialog({
  instance,
  apiId,
  existing,
}: {
  instance: string
  apiId: string
  /** The names of the API's stages now. */
  existing: string[]
}) {
  const suggestedName = existing.includes(apiDefaultStage) ? "" : apiDefaultStage
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(suggestedName)
  const [autoDeploy, setAutoDeploy] = useState(true)
  const create = useCreateApiStage(instance, apiId)

  // Each opening starts afresh, suggesting $default while the API has none.
  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setName(suggestedName)
      setAutoDeploy(true)
      create.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const stageName = name.trim()
    try {
      await create.mutateAsync({ name: stageName, autoDeploy })
    } catch {
      return // shown under the form
    }
    toast.success(`Created stage ${stageName}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <PlusIcon data-icon="inline-start" />
        Create stage
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create stage</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="stage-name">Stage name</FieldLabel>
            <Input
              id="stage-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              placeholder="prod"
              value={name}
              onValueChange={(next) => setName(next)}
            />
            <FieldDescription>
              $default serves the API at its endpoint; any other name is a path segment after it.
            </FieldDescription>
          </Field>
          <div className="flex items-start gap-3 text-sm">
            <Switch
              aria-label="Deploy changes automatically"
              checked={autoDeploy}
              onCheckedChange={setAutoDeploy}
            />
            <span>
              Deploy changes automatically. Otherwise the stage serves what the last deploy to it
              held.
            </span>
          </div>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!name.trim() || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
