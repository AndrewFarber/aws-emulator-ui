import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { type CfFunctionRuntime, cfFunctionRuntimes } from "@/api/cloudfront-functions/client"
import { useCreateCfFunction } from "@/api/cloudfront-functions/queries"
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
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { isStarterCode, starterCode } from "./starter-code"
import { StoreSelect } from "./store-select"

/** The runtime a new function starts with. */
const defaultRuntime: CfFunctionRuntime = "cloudfront-js-2.0"

/** A function name CloudFront accepts: 1 to 64 letters, numbers, hyphens and underscores. */
const namePattern = /^[a-zA-Z0-9_-]{1,64}$/

/** Creates a function in the DEVELOPMENT stage, optionally reading a key value store, then opens it. */
export function CreateFunctionDialog({
  instance,
  onCreated,
}: {
  instance: string
  onCreated: (name: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [comment, setComment] = useState("")
  const [runtime, setRuntime] = useState<CfFunctionRuntime>(defaultRuntime)
  const [storeArn, setStoreArn] = useState<string | undefined>()
  const [code, setCode] = useState(starterCode(defaultRuntime, false))
  const create = useCreateCfFunction(instance)

  function onOpenChange(next: boolean) {
    if (!next && create.isPending) return
    setOpen(next)
    if (!next) {
      setName("")
      setComment("")
      setRuntime(defaultRuntime)
      setStoreArn(undefined)
      setCode(starterCode(defaultRuntime, false))
      create.reset()
    }
  }

  // An untouched starter follows the runtime and store; edited code is kept.
  function onRuntimeChange(next: CfFunctionRuntime) {
    const nextStore = next === "cloudfront-js-2.0" ? storeArn : undefined
    setRuntime(next)
    setStoreArn(nextStore)
    if (isStarterCode(code)) setCode(starterCode(next, nextStore !== undefined))
  }

  function onStoreChange(next: string | undefined) {
    setStoreArn(next)
    if (isStarterCode(code)) setCode(starterCode(runtime, next !== undefined))
  }

  const nameValid = namePattern.test(name.trim())
  const ready = nameValid && code.trim() !== ""

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const fnName = name.trim()
    try {
      await create.mutateAsync({
        name: fnName,
        comment: comment.trim(),
        runtime,
        code,
        keyValueStoreArn: storeArn,
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Created function "${fnName}"`)
    onOpenChange(false)
    onCreated(fnName)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create function
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create function</DialogTitle>
            <DialogDescription>
              A CloudFront function in the DEVELOPMENT stage. In {instance} only; nothing reaches
              real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={(name !== "" && !nameValid) || undefined}>
            <FieldLabel htmlFor="cf-function-name">Function name</FieldLabel>
            <Input
              id="cf-function-name"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={name}
              onValueChange={(value) => setName(value)}
              aria-invalid={(name !== "" && !nameValid) || undefined}
            />
            <FieldDescription>
              Up to 64 characters: letters, numbers, hyphens and underscores.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="cf-function-comment">Comment</FieldLabel>
            <Input
              id="cf-function-comment"
              autoComplete="off"
              value={comment}
              onValueChange={(value) => setComment(value)}
            />
          </Field>
          <Field>
            <FieldLabel>Runtime</FieldLabel>
            <Select
              value={runtime}
              onValueChange={(next) =>
                onRuntimeChange((next as CfFunctionRuntime | null) ?? runtime)
              }
            >
              <SelectTrigger aria-label="Runtime" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {cfFunctionRuntimes.map((r) => (
                  <SelectItem key={r} value={r} label={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <StoreSelect
            instance={instance}
            value={storeArn}
            onChange={onStoreChange}
            disabled={runtime !== "cloudfront-js-2.0"}
          />
          <Field>
            <FieldLabel htmlFor="cf-function-code">Code</FieldLabel>
            <Textarea
              id="cf-function-code"
              spellCheck={false}
              className="max-h-80 min-h-48 font-mono text-xs"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            <FieldDescription>
              JavaScript with a handler(event) function. This one runs on viewer requests.
            </FieldDescription>
          </Field>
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
