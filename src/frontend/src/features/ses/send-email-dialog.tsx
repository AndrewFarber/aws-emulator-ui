import { SendIcon } from "lucide-react"
import { useState } from "react"
import type { SesIdentityDetails } from "@/api/ses/client"
import {
  useSendSesEmail,
  useSesAccount,
  useSesConfigurationSets,
  useSesTemplates,
} from "@/api/ses/queries"
import type { RegionParams } from "@/api/types"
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { whereText } from "@/lib/region-choice"
import { simulatorScenarios, splitAddresses, templateDataProblem } from "./ses-data"

/** The sender to start from: the address itself, or an address in the domain. */
function defaultSender(identity: SesIdentityDetails): string {
  return identity.type === "EMAIL_ADDRESS" ? identity.name : `test@${identity.name}`
}

/** No configuration set: the select's value for none. */
const noSet = "none"

/**
 * Sends a test email from an identity: a Simple message or a template with
 * data, to, CC and BCC, through a configuration set if one is chosen, and to
 * the mailbox simulator in one click. Shows the message ID SES returned. The
 * emulator delivers nothing; it accepts and counts the message.
 */
export function SendEmailDialog({
  where,
  identity,
}: {
  where: RegionParams
  identity: SesIdentityDetails
}) {
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(defaultSender(identity))
  const [to, setTo] = useState("")
  const [cc, setCc] = useState("")
  const [bcc, setBcc] = useState("")
  const [set, setSet] = useState(noSet)
  const [kind, setKind] = useState<"simple" | "template">("simple")
  const [subject, setSubject] = useState("")
  const [text, setText] = useState("")
  const [html, setHtml] = useState("")
  const [template, setTemplate] = useState("")
  const [data, setData] = useState("{}")
  const [messageId, setMessageId] = useState<string | undefined>(undefined)
  const send = useSendSesEmail(where)
  const account = useSesAccount(where)
  const templates = useSesTemplates(where)
  const sets = useSesConfigurationSets(where)

  const inSandbox = account.data?.productionAccessEnabled === false
  const dataProblem = kind === "template" ? templateDataProblem(data) : undefined

  function onOpenChange(next: boolean) {
    setOpen(next)
    // The message stays, to send again; only the last result goes.
    if (!next) {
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
        cc: splitAddresses(cc),
        bcc: splitAddresses(bcc),
        configurationSet: set === noSet ? undefined : set,
        content:
          kind === "template"
            ? { kind, template, data }
            : { kind, subject, text, html: html.trim() || undefined },
      })
      setMessageId(id)
    } catch {
      return // shown under the form
    }
    toast.success("Sent a test email")
  }

  const contentReady = kind === "template" ? template !== "" && !dataProblem : subject !== ""
  const ready = from.trim() !== "" && splitAddresses(to).length > 0 && contentReady

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <SendIcon data-icon="inline-start" />
        Send a test email
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Send a test email</DialogTitle>
            <DialogDescription>
              In {whereText(where)} only: the emulator accepts and counts the message but delivers
              it to nobody.
            </DialogDescription>
          </DialogHeader>
          {inSandbox && (
            <p className="text-sm text-muted-foreground">
              The account is in the sandbox, so every recipient has to be a verified identity too,
              or a mailbox simulator address. Request production access on the Sending page to send
              to any address.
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
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-xs text-muted-foreground">Mailbox simulator:</span>
              {simulatorScenarios.map((s) => (
                <Button
                  key={s.address}
                  type="button"
                  variant="ghost"
                  size="sm"
                  title={s.address}
                  onClick={() => setTo(s.address)}
                >
                  {s.label}
                </Button>
              ))}
            </div>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="send-cc">CC (optional)</FieldLabel>
              <Input
                id="send-cc"
                autoComplete="off"
                spellCheck={false}
                value={cc}
                onValueChange={(value) => setCc(value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="send-bcc">BCC (optional)</FieldLabel>
              <Input
                id="send-bcc"
                autoComplete="off"
                spellCheck={false}
                value={bcc}
                onValueChange={(value) => setBcc(value)}
              />
            </Field>
          </div>
          <Field>
            <FieldLabel>Configuration set</FieldLabel>
            <Select value={set} onValueChange={(next) => setSet((next as string | null) ?? noSet)}>
              <SelectTrigger aria-label="Configuration set" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={noSet} label="None">
                  None
                </SelectItem>
                {(sets.data ?? []).map((s) => (
                  <SelectItem key={s.name} value={s.name} label={s.name}>
                    {s.name}
                    {!s.sendingEnabled && <span className="text-muted-foreground">paused</span>}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Tabs value={kind} onValueChange={(next) => setKind(next as "simple" | "template")}>
            <TabsList aria-label="Content">
              <TabsTrigger value="simple">Simple</TabsTrigger>
              <TabsTrigger value="template">Template</TabsTrigger>
            </TabsList>
            <TabsContent value="simple" className="flex flex-col gap-3 pt-3">
              <Field>
                <FieldLabel htmlFor="send-subject">Subject</FieldLabel>
                <Input
                  id="send-subject"
                  autoComplete="off"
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
            </TabsContent>
            <TabsContent value="template" className="flex flex-col gap-3 pt-3">
              <Field>
                <FieldLabel>Template</FieldLabel>
                <Select
                  value={template || null}
                  placeholder="Pick a template"
                  onValueChange={(next) => setTemplate((next as string | null) ?? "")}
                >
                  <SelectTrigger aria-label="Template" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(templates.data ?? []).map((name) => (
                      <SelectItem key={name} value={name} label={name}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {templates.isSuccess && templates.data.length === 0 && (
                  <FieldDescription>
                    No templates yet: create one on the Templates page.
                  </FieldDescription>
                )}
              </Field>
              <Field data-invalid={dataProblem ? true : undefined}>
                <FieldLabel htmlFor="send-template-data">Template data</FieldLabel>
                <Textarea
                  id="send-template-data"
                  spellCheck={false}
                  className="min-h-20 font-mono text-xs"
                  value={data}
                  onChange={(e) => setData(e.target.value)}
                  aria-invalid={dataProblem ? true : undefined}
                />
                {dataProblem && <FieldError>{dataProblem}</FieldError>}
              </Field>
            </TabsContent>
          </Tabs>
          {send.isError && <FieldError>{errorMessage(send.error)}</FieldError>}
          {messageId && (
            <p role="status" className="text-sm">
              Sent message <span className="font-mono text-xs break-all">{messageId}</span>.
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={!ready || send.isPending}>
              {send.isPending ? "Sending…" : messageId ? "Send again" : "Send"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
