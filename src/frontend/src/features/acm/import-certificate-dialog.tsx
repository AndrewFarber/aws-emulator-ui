import { UploadIcon } from "lucide-react"
import { useState } from "react"

import { useImportAcmCertificate } from "@/api/acm/queries"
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
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/**
 * Imports a certificate made elsewhere, with its private key and optional
 * chain, as PEM; or, given reimportArn, replaces that imported certificate,
 * keeping its ARN (to test a new expiry).
 */
export function ImportCertificateDialog({
  instance,
  onImported,
  reimportArn,
}: {
  instance: string
  onImported: (id: string) => void
  reimportArn?: string
}) {
  const [open, setOpen] = useState(false)
  const [certificate, setCertificate] = useState("")
  const [privateKey, setPrivateKey] = useState("")
  const [chain, setChain] = useState("")
  const importCertificate = useImportAcmCertificate(instance)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setCertificate("")
      setPrivateKey("")
      setChain("")
      // Drops the mutation's copy of the private key too.
      importCertificate.reset()
    }
  }

  const ready = certificate.trim() !== "" && privateKey.trim() !== ""

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    let id: string
    try {
      id = await importCertificate.mutateAsync({
        certificate,
        privateKey,
        chain: chain.trim() || undefined,
        arn: reimportArn,
      })
    } catch {
      return // shown under the form
    }
    toast.success(reimportArn ? "Reimported the certificate" : "Imported the certificate")
    onOpenChange(false)
    onImported(id)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <UploadIcon data-icon="inline-start" />
        {reimportArn ? "Reimport" : "Import certificate"}
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>
              {reimportArn ? "Reimport the certificate" : "Import certificate"}
            </DialogTitle>
            <DialogDescription>
              Paste each part as PEM text. In {instance} only; nothing reaches real AWS.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="import-certificate">Certificate</FieldLabel>
            <Textarea
              id="import-certificate"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              rows={4}
              className="max-h-40 font-mono text-xs"
              placeholder="-----BEGIN CERTIFICATE-----"
              value={certificate}
              onChange={(e) => setCertificate(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="import-private-key">Private key</FieldLabel>
            <Textarea
              id="import-private-key"
              autoComplete="off"
              spellCheck={false}
              required
              rows={4}
              // Masks the key like a password field, which a textarea has no type for.
              className="max-h-40 font-mono text-xs [-webkit-text-security:disc]"
              placeholder="-----BEGIN PRIVATE KEY-----"
              value={privateKey}
              onChange={(e) => setPrivateKey(e.target.value)}
            />
            <FieldDescription>
              Unencrypted. It's sent to the instance and not kept here.
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="import-chain">Certificate chain (optional)</FieldLabel>
            <Textarea
              id="import-chain"
              autoComplete="off"
              spellCheck={false}
              rows={3}
              className="max-h-40 font-mono text-xs"
              placeholder="The intermediate certificates, then the root"
              value={chain}
              onChange={(e) => setChain(e.target.value)}
            />
          </Field>
          {importCertificate.isError && (
            <FieldError>{errorMessage(importCertificate.error)}</FieldError>
          )}
          <DialogFooter>
            <Button type="submit" disabled={!ready || importCertificate.isPending}>
              {importCertificate.isPending ? "Importing…" : "Import"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
