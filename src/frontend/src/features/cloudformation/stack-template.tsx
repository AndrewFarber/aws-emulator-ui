import { useStackTemplate } from "@/api/cloudformation/queries"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage } from "@/lib/format"

/** A template shown read-only. */
export function TemplateView({ body }: { body: string }) {
  return (
    <pre className="max-h-[32rem] overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap break-all">
      {body}
    </pre>
  )
}

/** A stack's template as sent, and as CloudFormation processed it when that differs. */
export function StackTemplateView({ instance, stack }: { instance: string; stack: string }) {
  const template = useStackTemplate(instance, stack)

  if (template.isPending) {
    return <Skeleton className="h-48" />
  }
  if (template.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the template</AlertTitle>
        <AlertDescription>{errorMessage(template.error)}</AlertDescription>
      </Alert>
    )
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
