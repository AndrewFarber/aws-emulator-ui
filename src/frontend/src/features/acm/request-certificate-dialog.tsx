import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { type AcmKeyAlgorithm, acmKeyAlgorithms } from "@/api/acm/client"
import { useRequestAcmCertificate } from "@/api/acm/queries"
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
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/** What each key algorithm is, for the form. */
const algorithmDescriptions: Record<AcmKeyAlgorithm, string> = {
  RSA_2048: "RSA, 2048 bits; works everywhere",
  EC_prime256v1: "ECDSA P-256; smaller and faster",
  EC_secp384r1: "ECDSA P-384; what the CDK offers beside P-256",
}

/** The names typed one per line, without blank lines or repeats. */
function namesFromLines(text: string): string[] {
  const names = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
  return names.filter((name, i) => names.indexOf(name) === i)
}

/** Requests a public certificate that DNS records validate. */
export function RequestCertificateDialog({
  instance,
  onRequested,
}: {
  instance: string
  onRequested: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [domain, setDomain] = useState("")
  const [alternatives, setAlternatives] = useState("")
  const [keyAlgorithm, setKeyAlgorithm] = useState<AcmKeyAlgorithm>("RSA_2048")
  const [exportable, setExportable] = useState(false)
  const request = useRequestAcmCertificate(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setDomain("")
      setAlternatives("")
      setKeyAlgorithm("RSA_2048")
      setExportable(false)
      request.reset()
    }
  }

  const name = domain.trim()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let id: string
    try {
      id = await request.mutateAsync({
        domain: name,
        alternativeNames: namesFromLines(alternatives).filter((n) => n !== name),
        keyAlgorithm,
        exportable,
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Requested a certificate for ${name}`)
    onOpenChange(false)
    onRequested(id)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Request certificate
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Request certificate</DialogTitle>
            <DialogDescription>
              A public certificate, validated by DNS records you add to Route 53. In {instance}{" "}
              only; nothing reaches real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="certificate-domain">Domain name</FieldLabel>
            <Input
              id="certificate-domain"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              placeholder="www.example.com or *.example.com"
              value={domain}
              onValueChange={(value) => setDomain(value)}
            />
            <FieldDescription>
              Create the domain's Route 53 hosted zone first: the emulator fails a request for a
              name under example.com (or another reserved name) that no hosted zone answers for.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="certificate-alternatives">Additional names (optional)</FieldLabel>
            <Textarea
              id="certificate-alternatives"
              autoComplete="off"
              spellCheck={false}
              rows={3}
              placeholder={"example.com\napi.example.com"}
              value={alternatives}
              onChange={(e) => setAlternatives(e.target.value)}
            />
            <FieldDescription>
              One per line. The certificate covers each of them too.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel>Key algorithm</FieldLabel>
            <Select
              value={keyAlgorithm}
              onValueChange={(next) =>
                setKeyAlgorithm((next as AcmKeyAlgorithm | null) ?? "RSA_2048")
              }
            >
              <SelectTrigger aria-label="Key algorithm" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {acmKeyAlgorithms.map((a) => (
                  <SelectItem key={a} value={a} label={a}>
                    {a}
                    <span className="text-muted-foreground">{algorithmDescriptions[a]}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <div className="flex items-start gap-3 text-sm">
            <Switch
              aria-label="Allow export"
              checked={exportable}
              onCheckedChange={setExportable}
            />
            <span>
              Allow export: the certificate&apos;s private key can be exported once issued
            </span>
          </div>
          {request.isError && <FieldError>{errorMessage(request.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={name === "" || request.isPending}>
              {request.isPending ? "Requesting…" : "Request"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
