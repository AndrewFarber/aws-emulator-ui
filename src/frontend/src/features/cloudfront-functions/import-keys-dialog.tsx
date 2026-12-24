import { ImportIcon } from "lucide-react"
import { useId, useState } from "react"
import type { KvsKey } from "@/api/cloudfront-functions/client"
import { useUpdateKvsKeys } from "@/api/cloudfront-functions/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { whereText } from "@/lib/region-choice"
import {
  changesOf,
  keysMissingFrom,
  maxKeysPerChange,
  parseKeys,
} from "../../api/cloudfront-functions/kvs-data"

/** One key per line, as keys to delete. */
function parseDeletes(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
}

/**
 * Imports keys pasted in AWS's import format or as key=value lines, and
 * deletes keys: those listed, or every key the import doesn't name. Applied in
 * UpdateKeys changes of at most 50 keys.
 */
export function ImportKeysDialog({
  where,
  arn,
  current,
}: {
  where: RegionParams
  arn: string
  /** The store's keys now, for "replace every key". */
  current: KvsKey[]
}) {
  const keysId = useId()
  const deletesId = useId()
  const [keysText, setKeysText] = useState("")
  const [deletesText, setDeletesText] = useState("")
  const [replace, setReplace] = useState(false)
  const update = useUpdateKvsKeys(where, arn)

  const dialog = useFormDialog({
    mutation: update,
    onClose: () => {
      setKeysText("")
      setDeletesText("")
      setReplace(false)
    },
    holdWhilePending: true,
  })

  const parsed = keysText.trim() === "" ? { keys: [] } : parseKeys(keysText)
  const puts = parsed.keys
  const deletes = replace ? keysMissingFrom(current, puts) : parseDeletes(deletesText)
  const changes = changesOf(puts, deletes).length
  const ready = puts.length + deletes.length > 0 && parsed.problem === undefined

  async function save() {
    await update.mutateAsync({ puts, deletes })
    toast.success(`Put ${puts.length} and deleted ${deletes.length} keys`)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <ImportIcon data-icon="inline-start" />
          Import
        </>
      }
      triggerRender={<Button variant="outline" />}
      title="Import keys"
      description={
        <>
          Puts and deletes keys with UpdateKeys, {maxKeysPerChange} keys a change. In{" "}
          {whereText(where, "cloudfrontkeyvaluestore")} only; nothing reaches real AWS.
        </>
      }
      mutation={update}
      onSubmit={save}
      submitLabel="Apply"
      pendingLabel="Applying…"
      disabled={!ready}
      contentClassName="sm:max-w-xl"
    >
      <Field data-invalid={parsed.problem ? true : undefined}>
        <FieldLabel htmlFor={keysId}>Keys to put</FieldLabel>
        <Textarea
          id={keysId}
          spellCheck={false}
          className="min-h-32 font-mono text-xs"
          placeholder={'{"data": [{"key": "greeting", "value": "hello"}]}\nor greeting=hello lines'}
          value={keysText}
          onChange={(e) => setKeysText(e.target.value)}
          aria-invalid={parsed.problem ? true : undefined}
        />
        <FieldDescription>
          {parsed.problem ??
            "AWS's import format (what Export copies, and the CDK's ImportSource reads), or one key=value per line."}
        </FieldDescription>
      </Field>
      <Label>
        <Checkbox checked={replace} onCheckedChange={(next) => setReplace(next === true)} />
        Replace every key: delete the keys the import doesn&apos;t name
      </Label>
      {!replace && (
        <Field>
          <FieldLabel htmlFor={deletesId}>Keys to delete</FieldLabel>
          <Textarea
            id={deletesId}
            spellCheck={false}
            className="min-h-16 font-mono text-xs"
            value={deletesText}
            onChange={(e) => setDeletesText(e.target.value)}
          />
          <FieldDescription>One key per line.</FieldDescription>
        </Field>
      )}
      {ready && (
        <p className="text-sm text-muted-foreground">
          Puts {puts.length} and deletes {deletes.length} keys in {changes}{" "}
          {changes === 1 ? "change" : "changes"}
          {changes > 1 ? "; each is all or nothing, the whole isn't." : "."}
        </p>
      )}
    </FormDialog>
  )
}
