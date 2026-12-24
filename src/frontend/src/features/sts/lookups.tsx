import { useId, useState } from "react"
import { useDecodeAuthorizationMessage, useGetAccessKeyInfo } from "@/api/sts/queries"
import type { RegionParams } from "@/api/types"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { CallError } from "./call-error"

/** Looks up the account an access key ID belongs to, with GetAccessKeyInfo. */
export function AccessKeyInfo({ where }: { where: RegionParams }) {
  const lookUp = useGetAccessKeyInfo(where)
  const [accessKeyId, setAccessKeyId] = useState("")
  const id = useId()

  function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    lookUp.mutate(accessKeyId.trim())
  }

  // A new key makes the last answer stale.
  function onChange(value: string) {
    setAccessKeyId(value)
    lookUp.reset()
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <Field className="max-w-md">
        <FieldLabel htmlFor={id}>Access key ID</FieldLabel>
        <Input
          id={id}
          autoComplete="off"
          spellCheck={false}
          className="font-mono"
          value={accessKeyId}
          onValueChange={onChange}
        />
      </Field>
      <div>
        <Button type="submit" disabled={!accessKeyId.trim() || lookUp.isPending}>
          {lookUp.isPending ? "Looking up…" : "Look up account"}
        </Button>
      </div>
      {lookUp.data && (
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Account</dt>
          <dd className="font-mono text-xs">{lookUp.data}</dd>
        </dl>
      )}
      {lookUp.isError && <CallError title="Couldn't look up the key" error={lookUp.error} />}
    </form>
  )
}

/** The decoded message, indented when it's JSON. */
function pretty(message: string): string {
  try {
    return JSON.stringify(JSON.parse(message), null, 2)
  } catch {
    return message
  }
}

/** Decodes an encoded authorization failure message, with DecodeAuthorizationMessage. */
export function DecodeMessage({ where }: { where: RegionParams }) {
  const decode = useDecodeAuthorizationMessage(where)
  const [message, setMessage] = useState("")
  const id = useId()

  function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    decode.mutate(message.trim())
  }

  // A new message makes the last answer stale.
  function onChange(value: string) {
    setMessage(value)
    decode.reset()
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Some authorization failures carry an encoded message; this decodes it into the decision that
        refused the call.
      </p>
      <Field>
        <FieldLabel htmlFor={id}>Encoded message</FieldLabel>
        <Textarea
          id={id}
          spellCheck={false}
          className="min-h-20 font-mono text-xs"
          value={message}
          onChange={(e) => onChange(e.target.value)}
        />
      </Field>
      <div>
        <Button type="submit" disabled={!message.trim() || decode.isPending}>
          {decode.isPending ? "Decoding…" : "Decode"}
        </Button>
      </div>
      {decode.data && (
        <div className="flex flex-col gap-1">
          <span className="text-sm text-muted-foreground">Decoded message</span>
          <pre className="max-h-64 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs break-all whitespace-pre-wrap">
            {pretty(decode.data)}
          </pre>
        </div>
      )}
      {decode.isError && <CallError title="Couldn't decode the message" error={decode.error} />}
    </form>
  )
}
