import { PlusIcon } from "lucide-react"
import { useState } from "react"

import type { NewApiIntegration } from "@/api/apigateway/client"
import { useCreateApiIntegration } from "@/api/apigateway/queries"
import { useFunctions } from "@/api/lambda/queries"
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** What an integration can send requests to, as this dialog offers them. */
const integrationTypes = [
  { value: "lambda", label: "Lambda function" },
  { value: "http", label: "HTTP URL" },
] as const

type IntegrationType = (typeof integrationTypes)[number]["value"]

/**
 * Adds an integration: a Lambda function, picked from the instance's own, or
 * a URL. For a function, it can also add the permission API Gateway needs.
 */
export function CreateIntegrationDialog({ instance, apiId }: { instance: string; apiId: string }) {
  const [open, setOpen] = useState(false)
  const [type, setType] = useState<IntegrationType>("lambda")
  const [functionArn, setFunctionArn] = useState("")
  const [allowInvoke, setAllowInvoke] = useState(true)
  const [url, setUrl] = useState("")
  const create = useCreateApiIntegration(instance, apiId)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setType("lambda")
      setFunctionArn("")
      setAllowInvoke(true)
      setUrl("")
      create.reset()
    }
  }

  const ready = type === "lambda" ? functionArn !== "" : url.trim() !== ""

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let integration: NewApiIntegration
    if (type === "lambda") {
      integration = { type: "lambda", functionArn, allowInvoke }
    } else {
      integration = { type: "http", url: url.trim() }
    }
    try {
      await create.mutateAsync(integration)
    } catch {
      return // shown under the form
    }
    toast.success("Added an integration")
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <PlusIcon data-icon="inline-start" />
        Add integration
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Add integration</DialogTitle>
            <DialogDescription>
              What answers a route's requests, in {instance} only; nothing reaches real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel>Send requests to</FieldLabel>
            <Select
              value={type}
              onValueChange={(next) =>
                setType(integrationTypes.find((t) => t.value === next)?.value ?? "lambda")
              }
            >
              <SelectTrigger aria-label="Send requests to" className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {integrationTypes.map((t) => (
                  <SelectItem key={t.value} value={t.value} label={t.label}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {type === "lambda" ? (
            <FunctionFields
              instance={instance}
              functionArn={functionArn}
              onFunctionArn={setFunctionArn}
              allowInvoke={allowInvoke}
              onAllowInvoke={setAllowInvoke}
            />
          ) : (
            <Field>
              <FieldLabel htmlFor="integration-url">URL</FieldLabel>
              <Input
                id="integration-url"
                type="url"
                autoComplete="off"
                spellCheck={false}
                required
                placeholder="https://example.com/items"
                value={url}
                onValueChange={(next) => setUrl(next)}
              />
              <FieldDescription>
                An HTTP proxy: requests of every method go to this URL as they came.
              </FieldDescription>
            </Field>
          )}
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!ready || create.isPending}>
              {create.isPending ? "Adding…" : "Add integration"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Picks a function, and whether to let API Gateway invoke it. */
function FunctionFields(props: {
  instance: string
  functionArn: string
  onFunctionArn: (arn: string) => void
  allowInvoke: boolean
  onAllowInvoke: (allow: boolean) => void
}) {
  const functions = useFunctions(props.instance)
  const all = functions.data ?? []

  return (
    <>
      <Field>
        <FieldLabel>Function</FieldLabel>
        <Select value={props.functionArn} onValueChange={(next) => props.onFunctionArn(next ?? "")}>
          <SelectTrigger aria-label="Function" className="w-full" disabled={all.length === 0}>
            <SelectValue
              placeholder={functions.isPending ? "Loading functions…" : "Pick a function"}
            />
          </SelectTrigger>
          <SelectContent>
            {all.map((f) => (
              <SelectItem key={f.arn} value={f.arn} label={f.name}>
                {f.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldDescription>
          {functions.isSuccess && all.length === 0
            ? `No functions in ${props.instance}; create one on the Lambda page.`
            : "A Lambda proxy: the function gets the whole request (payload format 2.0) and its answer is the response."}
        </FieldDescription>
        {functions.isError && <FieldError>{errorMessage(functions.error)}</FieldError>}
      </Field>
      <div className="flex items-start gap-3 text-sm">
        <Switch
          aria-label="Let API Gateway invoke the function"
          checked={props.allowInvoke}
          onCheckedChange={props.onAllowInvoke}
        />
        <span>
          Let API Gateway invoke the function: adds a statement to the function&apos;s policy for
          this API. Without one, the API answers 500 instead of running it.
        </span>
      </div>
    </>
  )
}
