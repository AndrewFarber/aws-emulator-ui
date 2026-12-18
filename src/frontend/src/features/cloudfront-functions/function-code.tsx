import { SaveIcon } from "lucide-react"
import { useState } from "react"

import type { CfFunctionDetails } from "@/api/cloudfront-functions/client"
import { useCfFunctionCode, useUpdateCfFunction } from "@/api/cloudfront-functions/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { StoreSelect } from "./store-select"

/** The DEVELOPMENT stage's code, editable, with the store it reads. */
export function FunctionCode({ instance, fn }: { instance: string; fn: CfFunctionDetails }) {
  const code = useCfFunctionCode(instance, fn.name, "DEVELOPMENT")

  if (code.isPending) {
    return <Skeleton className="h-48" />
  }
  if (code.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the code</AlertTitle>
        <AlertDescription>{errorMessage(code.error)}</AlertDescription>
      </Alert>
    )
  }
  // Keyed by version and code, so a saved change (or one made elsewhere) starts a
  // fresh draft whichever of the two refetches lands first.
  const version = `${fn.development.etag}\n${code.data}`
  return <CodeEditor key={version} instance={instance} fn={fn} savedCode={code.data} />
}

function CodeEditor({
  instance,
  fn,
  savedCode,
}: {
  instance: string
  fn: CfFunctionDetails
  savedCode: string
}) {
  const savedStore = fn.keyValueStoreArns[0]
  const [draft, setDraft] = useState(savedCode)
  const [storeArn, setStoreArn] = useState<string | undefined>(savedStore)
  const update = useUpdateCfFunction(instance)
  const changed = draft !== savedCode || storeArn !== savedStore

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await update.mutateAsync({ fn, code: draft, keyValueStoreArn: storeArn })
    } catch {
      return // shown under the form
    }
    toast.success(`Saved the code of "${fn.name}"`, {
      description: "Test it, then publish to copy it to LIVE.",
    })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Field>
        <FieldLabel htmlFor="cf-function-code-editor">Code (DEVELOPMENT)</FieldLabel>
        <Textarea
          id="cf-function-code-editor"
          spellCheck={false}
          className="max-h-[32rem] min-h-64 font-mono text-xs"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <FieldDescription>
          Saving changes only the DEVELOPMENT stage; LIVE keeps the published code.
        </FieldDescription>
      </Field>
      <StoreSelect
        instance={instance}
        value={storeArn}
        onChange={setStoreArn}
        disabled={fn.runtime !== "cloudfront-js-2.0"}
      />
      {update.isError && <FieldError>{errorMessage(update.error)}</FieldError>}
      <div className="flex gap-2">
        <Button type="submit" disabled={!changed || update.isPending}>
          <SaveIcon data-icon="inline-start" />
          {update.isPending ? "Saving…" : "Save code"}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!changed || update.isPending}
          onClick={() => {
            setDraft(savedCode)
            setStoreArn(savedStore)
          }}
        >
          Discard changes
        </Button>
      </div>
    </form>
  )
}
