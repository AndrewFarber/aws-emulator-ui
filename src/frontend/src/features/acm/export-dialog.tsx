import { DownloadIcon } from "lucide-react"
import { useState } from "react"
import type { AcmCertificateDetails, AcmExport } from "@/api/acm/client"
import { useExportAcmCertificate } from "@/api/acm/queries"
import type { RegionParams } from "@/api/types"
import { CopyButton } from "@/components/copy-button"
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
import { errorMessage } from "@/lib/format"

/** ACM's shortest passphrase for an exported key. */
const shortestPassphrase = 4

/**
 * Exports a certificate requested with export allowed: the certificate, its
 * chain and its private key, the key encrypted with a passphrase. Nothing is
 * kept once the dialog closes.
 */
export function ExportCertificateDialog({
  where,
  certificate,
}: {
  where: RegionParams
  certificate: AcmCertificateDetails
}) {
  const [open, setOpen] = useState(false)
  const [passphrase, setPassphrase] = useState("")
  // The exported key lives here only, never in a query or mutation cache.
  const [exported, setExported] = useState<AcmExport>()
  const exportCertificate = useExportAcmCertificate(where)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setPassphrase("")
      setExported(undefined)
      exportCertificate.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const result = await exportCertificate
      .mutateAsync({ arn: certificate.arn, passphrase })
      .catch(() => undefined)
    if (!result) return
    setExported(result)
    // Drops the result, key included, from the mutation; the error, if any, stays.
    exportCertificate.reset()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <DownloadIcon data-icon="inline-start" />
        Export
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Export the certificate for {certificate.domain}</DialogTitle>
            <DialogDescription>
              The certificate, its chain and its private key; the key comes encrypted with the
              passphrase.
            </DialogDescription>
          </DialogHeader>
          {!exported && (
            <Field>
              <FieldLabel htmlFor="acm-export-passphrase">Passphrase</FieldLabel>
              <Input
                id="acm-export-passphrase"
                type="password"
                autoComplete="new-password"
                autoFocus
                value={passphrase}
                onValueChange={(next) => setPassphrase(next)}
              />
              <FieldDescription>
                At least {shortestPassphrase} characters; openssl asks for it to read the key.
              </FieldDescription>
            </Field>
          )}
          {exportCertificate.isError && (
            <FieldError>{errorMessage(exportCertificate.error)}</FieldError>
          )}
          {exported && (
            <div className="flex flex-col gap-3">
              <Pem label="Certificate" value={exported.certificate} />
              {exported.chain && <Pem label="Chain" value={exported.chain} />}
              <Pem label="Private key (encrypted)" value={exported.privateKey} />
              <p className="text-xs text-muted-foreground">
                Save the key as private-key.pem; <code>openssl pkey -in private-key.pem</code> asks
                for the passphrase and prints it decrypted.
              </p>
            </div>
          )}
          <DialogFooter>
            {!exported && (
              <Button
                type="submit"
                disabled={passphrase.length < shortestPassphrase || exportCertificate.isPending}
              >
                {exportCertificate.isPending ? "Exporting…" : "Export"}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** One PEM block, selectable, with a copy button. */
function Pem({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1">
        <span className="text-sm font-medium">{label}</span>
        <CopyButton text={value} what={label.toLowerCase()} />
      </div>
      <pre className="max-h-40 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs">
        {value}
      </pre>
    </div>
  )
}
