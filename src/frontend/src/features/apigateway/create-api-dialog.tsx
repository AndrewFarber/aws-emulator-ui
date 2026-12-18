import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { useCreateApiGatewayApi } from "@/api/apigateway/queries"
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
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** The origins typed one per line, without blank lines. */
function parseOrigins(text: string): string[] {
  const lines = text.split("\n").map((line) => line.trim())
  return lines.filter((line) => line !== "")
}

/**
 * Creates an HTTP API, optionally with CORS and the $default stage. WebSocket
 * APIs aren't offered: their routes and integrations work differently.
 */
export function CreateApiDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (api: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [cors, setCors] = useState(false)
  const [origins, setOrigins] = useState("*")
  const [defaultStage, setDefaultStage] = useState(true)
  const create = useCreateApiGatewayApi(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setName("")
      setDescription("")
      setCors(false)
      setOrigins("*")
      setDefaultStage(true)
      create.reset()
    }
  }

  const allowOrigins = cors ? parseOrigins(origins) : []
  const ready = name.trim() !== "" && (!cors || allowOrigins.length > 0)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const apiName = name.trim()
    let api: string
    try {
      api = await create.mutateAsync({
        name: apiName,
        description: description.trim() || undefined,
        allowOrigins,
        defaultStage,
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Created API ${apiName}`)
    onOpenChange(false)
    onCreated(api)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create HTTP API
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create HTTP API</DialogTitle>
            <DialogDescription>
              In {instance} only; nothing reaches real AWS. Add integrations and routes on its page.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="api-name">Name</FieldLabel>
            <Input
              id="api-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              placeholder="my-api"
              value={name}
              onValueChange={(next) => setName(next)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="api-description">Description (optional)</FieldLabel>
            <Input
              id="api-description"
              autoComplete="off"
              value={description}
              onValueChange={(next) => setDescription(next)}
            />
          </Field>
          <div className="flex items-start gap-3 text-sm">
            <Switch aria-label="Turn on CORS" checked={cors} onCheckedChange={setCors} />
            <span>
              Turn on CORS: browsers on the origins below may call the API, with any method and
              header.
            </span>
          </div>
          {cors && (
            <Field>
              <FieldLabel htmlFor="api-origins">Allowed origins</FieldLabel>
              <Textarea
                id="api-origins"
                spellCheck={false}
                className="min-h-16 font-mono text-xs"
                placeholder="https://app.example.com"
                value={origins}
                onChange={(e) => setOrigins(e.target.value)}
              />
              <FieldDescription>One per line; * allows every origin.</FieldDescription>
            </Field>
          )}
          <div className="flex items-start gap-3 text-sm">
            <Switch
              aria-label="Create the $default stage"
              checked={defaultStage}
              onCheckedChange={setDefaultStage}
            />
            <span>
              Create the $default stage, which serves the API at its endpoint and deploys each
              change on its own.
            </span>
          </div>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!ready || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
