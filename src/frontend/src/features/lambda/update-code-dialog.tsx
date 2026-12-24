import { UploadIcon } from "lucide-react"
import { useState } from "react"
import { type LambdaCode, type LambdaFunctionDetails, lambdaIsSettling } from "@/api/lambda/client"
import { useUpdateFunctionCode } from "@/api/lambda/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { ImageField } from "./image-field"
import {
  type InlineCode,
  InlineCodeFields,
  initialInlineCode,
  isInlineCodeReady,
  zipPackage,
} from "./inline-code"
import { inlineRuntimes, templateCode } from "./runtimes"

/** Inline code to start from: the function's runtime and handler, with the hello-world source. */
function startingCode(fn: LambdaFunctionDetails): InlineCode {
  const offered = inlineRuntimes.some((r) => r.id === fn.runtime)
  if (!offered || !fn.handler) return initialInlineCode()
  return {
    runtime: fn.runtime,
    handler: fn.handler,
    source: templateCode(fn.runtime, fn.handler),
  }
}

/**
 * Replaces a function's code: new inline code for a .zip function, or another
 * image for a container image function. Waits until Lambda has applied it.
 */
export function UpdateCodeDialog({
  where,
  fn,
}: {
  where: RegionParams
  fn: LambdaFunctionDetails
}) {
  const [code, setCode] = useState<InlineCode>(initialInlineCode())
  const [imageUri, setImageUri] = useState("")
  const update = useUpdateFunctionCode(where, fn.name)
  const zip = fn.packageType !== "Image"

  const dialog = useFormDialog({
    mutation: update,
    onOpen: () => {
      setCode(startingCode(fn))
      setImageUri(fn.imageUri ?? "")
    },
    holdWhilePending: true,
  })

  const ready = zip ? isInlineCodeReady(code) : imageUri.trim() !== ""

  async function save() {
    const packaged: LambdaCode = zip
      ? zipPackage(code)
      : { packageType: "Image", imageUri: imageUri.trim() }
    await update.mutateAsync(packaged)
    toast.success(`Updated the code of "${fn.name}"`)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <UploadIcon data-icon="inline-start" />
          Update code
        </>
      }
      triggerRender={<Button variant="outline" disabled={lambdaIsSettling(fn)} />}
      title="Update code"
      description={
        zip
          ? "Replaces the whole package with the file below. The current code can't be shown here, so this starts from the hello-world handler."
          : "Points the function at another image."
      }
      mutation={update}
      onSubmit={save}
      submitLabel="Update"
      pendingLabel="Updating…"
      disabled={!ready}
      contentClassName="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
    >
      {zip ? (
        <InlineCodeFields code={code} onChange={setCode} />
      ) : (
        <ImageField where={where} value={imageUri} onChange={setImageUri} />
      )}
    </FormDialog>
  )
}
