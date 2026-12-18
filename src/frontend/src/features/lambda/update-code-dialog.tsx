import { UploadIcon } from "lucide-react"
import { useState } from "react"

import { type LambdaCode, type LambdaFunctionDetails, lambdaIsSettling } from "@/api/lambda/client"
import { useUpdateFunctionCode } from "@/api/lambda/queries"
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
  instance,
  fn,
}: {
  instance: string
  fn: LambdaFunctionDetails
}) {
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState<InlineCode>(initialInlineCode())
  const [imageUri, setImageUri] = useState("")
  const update = useUpdateFunctionCode(instance, fn.name)
  const zip = fn.packageType !== "Image"

  function onOpenChange(next: boolean) {
    if (!next && update.isPending) return
    setOpen(next)
    if (next) {
      setCode(startingCode(fn))
      setImageUri(fn.imageUri ?? "")
    } else {
      update.reset()
    }
  }

  const ready = zip ? isInlineCodeReady(code) : imageUri.trim() !== ""

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const packaged: LambdaCode = zip
      ? zipPackage(code)
      : { packageType: "Image", imageUri: imageUri.trim() }
    try {
      await update.mutateAsync(packaged)
    } catch {
      return // shown under the form
    }
    toast.success(`Updated the code of "${fn.name}"`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" disabled={lambdaIsSettling(fn)} />}>
        <UploadIcon data-icon="inline-start" />
        Update code
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Update code</DialogTitle>
            <DialogDescription>
              {zip
                ? "Replaces the whole package with the file below. The current code can't be shown here, so this starts from the hello-world handler."
                : "Points the function at another image."}
            </DialogDescription>
          </DialogHeader>
          {zip ? (
            <InlineCodeFields code={code} onChange={setCode} />
          ) : (
            <ImageField instance={instance} value={imageUri} onChange={setImageUri} />
          )}
          {update.isError && <FieldError>{errorMessage(update.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!ready || update.isPending}>
              {update.isPending ? "Updating…" : "Update"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
