import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { apiDefaultStage } from "@/api/apigateway/client"
import { useCreateApiStage } from "@/api/apigateway/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { whereText } from "@/lib/region-choice"

/**
 * Creates a stage. It suggests $default while the API has none, and
 * deploying on its own, so changes are served at once.
 */
export function CreateStageDialog({
  where,
  apiId,
  existing,
}: {
  where: RegionParams
  apiId: string
  /** The names of the API's stages now. */
  existing: string[]
}) {
  const suggestedName = existing.includes(apiDefaultStage) ? "" : apiDefaultStage
  const [name, setName] = useState(suggestedName)
  const [autoDeploy, setAutoDeploy] = useState(true)
  const create = useCreateApiStage(where, apiId)

  // Each opening starts afresh, suggesting $default while the API has none.
  const dialog = useFormDialog({
    mutation: create,
    onOpen: () => {
      setName(suggestedName)
      setAutoDeploy(true)
    },
  })

  async function save() {
    const stageName = name.trim()
    await create.mutateAsync({ name: stageName, autoDeploy })
    toast.success(`Created stage ${stageName}`)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Create stage
        </>
      }
      triggerRender={<Button variant="outline" size="sm" />}
      title="Create stage"
      description={<>In {whereText(where)} only; nothing reaches real AWS.</>}
      mutation={create}
      onSubmit={save}
      submitLabel="Create"
      pendingLabel="Creating…"
      disabled={!name.trim()}
    >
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
          Deploy changes automatically. Otherwise the stage serves what the last deploy to it held.
        </span>
      </div>
    </FormDialog>
  )
}
