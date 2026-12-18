import { SendIcon } from "lucide-react"
import { useState } from "react"

import type { SesIdentityDetails } from "@/api/ses/client"
import { useSendSesEmail, useSesAccount } from "@/api/ses/queries"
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
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** The addresses in a comma- or space-separated list, without blanks. */
function splitAddresses(list: string): string[] {
  return list.split(/[\s,;]+/).filter((address) => address !== "")
}

/** The sender to start from: the address itself, or an address in the domain. */
function defaultSender(identity: SesIdentityDetails): string {
  return identity.type === "EMAIL_ADDRESS" ? identity.name : `test@${identity.name}`
}

/**
 * Sends a Simple email from an identity, then shows the message ID SES
 * returned. The emulator delivers nothing; it only accepts and counts it.
 */
export function SendEmailDialog({
  instance,
  identity,
}: {
  instance: string
  identity: SesIdentityDetails
}) {
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(defaultSender(identity))
  const [to, setTo] = useState("")
  const [subject, setSubject] = useState("")
  const [text, setText] = useState("")
  const [html, setHtml] = useState("")
  const [messageId, setMessageId] = useState<string | undefined>(undefined)
  const send = useSendSesEmail(instance)
  const account = useSesAccount(instance)

  const inSandbox = account.data?.productionAccessEnabled === false

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setFrom(defaultSender(identity))
      setTo("")
      setSubject("")
      setText("")
      setHtml("")
      setMessageId(undefined)
      send.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setMessageId(undefined)
    try {
      const id = await send.mutateAsync({
        from: from.trim(),
        to: splitAddresses(to),
        subject,
        text,
        html: html.trim() || undefined,
      })
      setMessageId(id)
    } catch {
      return // shown under the form
    }
    toast.success("Sent a test email")
  }

  const ready = from.trim() !== "" && splitAddresses(to).length > 0 && subject !== ""

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <SendIcon data-icon="inline-start" />
        Send a test email
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Send a test email</DialogTitle>
            <DialogDescription>
              In {instance} only: the emulator accepts and counts the message but delivers it to
              nobody.
            </DialogDescription>
          </DialogHeader>
          {inSandbox && (
            <p className="text-sm text-muted-foreground">
              The account is in the sandbox, so every recipient has to be a verified identity too,
              or a mailbox simulator address such as success@simulator.amazonses.com. Request
              production access on the Sending page to send to any address.
            </p>
          )}
          <Field>
            <FieldLabel htmlFor="send-from">From</FieldLabel>
            <Input
              id="send-from"
              autoComplete="off"
              spellCheck={false}
              required
              readOnly={identity.type === "EMAIL_ADDRESS"}
              value={from}
              onValueChange={(value) => setFrom(value)}
            />
            {identity.type !== "EMAIL_ADDRESS" && (
              <FieldDescription>Any address in {identity.name}.</FieldDescription>
            )}
          </Field>
          <Field>
            <FieldLabel htmlFor="send-to">To</FieldLabel>
            <Input
              id="send-to"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              placeholder="someone@example.com"
              value={to}
              onValueChange={(value) => setTo(value)}
            />
            <FieldDescription>Separate several addresses with commas.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="send-subject">Subject</FieldLabel>
            <Input
              id="send-subject"
              autoComplete="off"
              required
              value={subject}
              onValueChange={(value) => setSubject(value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="send-text">Text body</FieldLabel>
            <Textarea
              id="send-text"
              className="min-h-20"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="send-html">HTML body (optional)</FieldLabel>
            <Textarea
              id="send-html"
              className="min-h-20 font-mono text-xs"
              value={html}
              onChange={(e) => setHtml(e.target.value)}
            />
          </Field>
          {send.isError && <FieldError>{errorMessage(send.error)}</FieldError>}
          {messageId && (
            <p role="status" className="text-sm">
              Sent message <span className="font-mono text-xs break-all">{messageId}</span>.
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={!ready || send.isPending}>
              {send.isPending ? "Sending…" : "Send"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
