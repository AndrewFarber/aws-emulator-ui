import { useStackTemplate } from "@/api/cloudformation/queries"
import type { RegionParams } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { Skeleton } from "@/components/ui/skeleton"

/** A template shown read-only. */
export function TemplateView({ body }: { body: string }) {
  return (
    <pre className="max-h-[32rem] overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap break-all">
      {body}
    </pre>
  )
}

/** A stack's template as sent, and as CloudFormation processed it when that differs. */
export function StackTemplateView({ where, stack }: { where: RegionParams; stack: string }) {
  const template = useStackTemplate(where, stack)

  if (template.isPending) {
    return <Skeleton className="h-48" />
  }
  if (template.isError) {
    return <CallFailed error={template.error}>Couldn't read the template</CallFailed>
  }
  const { original, processed } = template.data
  const showProcessed = processed !== undefined && processed !== original
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-sm font-medium">{showProcessed ? "Original" : "Template"}</h2>
      <TemplateView body={original} />
      {showProcessed && (
        <>
          <h2 className="text-sm font-medium">Processed (transforms applied)</h2>
          <TemplateView body={processed} />
        </>
      )}
    </div>
  )
}
