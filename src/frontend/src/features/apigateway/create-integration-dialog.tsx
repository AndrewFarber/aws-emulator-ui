import { PlusIcon } from "lucide-react"
import { useState } from "react"
import type { NewApiIntegration } from "@/api/apigateway/client"
import { useCreateApiIntegration } from "@/api/apigateway/queries"
import { useFunctions } from "@/api/lambda/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Button } from "@/components/ui/button"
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
import { whereText } from "@/lib/region-choice"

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
export function CreateIntegrationDialog({ where, apiId }: { where: RegionParams; apiId: string }) {
  const [type, setType] = useState<IntegrationType>("lambda")
  const [functionArn, setFunctionArn] = useState("")
  const [allowInvoke, setAllowInvoke] = useState(true)
  const [url, setUrl] = useState("")
  const create = useCreateApiIntegration(where, apiId)

  const dialog = useFormDialog({
    mutation: create,
    onClose: () => {
      setType("lambda")
      setFunctionArn("")
      setAllowInvoke(true)
      setUrl("")
    },
  })

  const ready = type === "lambda" ? functionArn !== "" : url.trim() !== ""

  async function save() {
    let integration: NewApiIntegration
    if (type === "lambda") {
      integration = { type: "lambda", functionArn, allowInvoke }
    } else {
      integration = { type: "http", url: url.trim() }
    }
    await create.mutateAsync(integration)
    toast.success("Added an integration")
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Add integration
        </>
      }
      triggerRender={<Button variant="outline" size="sm" />}
      title="Add integration"
      description={
        <>What answers a route's requests, in {whereText(where)} only; nothing reaches real AWS.</>
      }
      mutation={create}
      onSubmit={save}
      submitLabel="Add integration"
      pendingLabel="Adding…"
      disabled={!ready}
    >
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
          where={where}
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
    </FormDialog>
  )
}

/** Picks a function, and whether to let API Gateway invoke it. */
function FunctionFields(props: {
  where: RegionParams
  functionArn: string
  onFunctionArn: (arn: string) => void
  allowInvoke: boolean
  onAllowInvoke: (allow: boolean) => void
}) {
  const functions = useFunctions(props.where)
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
            ? `No functions in ${whereText(props.where)}; create one on the Lambda page.`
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
