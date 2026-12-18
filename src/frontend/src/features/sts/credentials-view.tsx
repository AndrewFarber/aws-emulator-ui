import { CopyIcon, EyeIcon, EyeOffIcon } from "lucide-react"
import { useState } from "react"

import type { TemporaryCredentials } from "@/api/sts/client"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { errorMessage, formatDate } from "@/lib/format"

/** The secret parts of temporary credentials. */
type Secrets = { secretAccessKey: string; sessionToken: string }

/**
 * Temporary credentials as a page holds them, in its local state only. The
 * secret parts are dropped once a person hides them.
 */
export type HeldCredentials = {
  accessKeyId: string
  expiration?: string
  secrets?: Secrets
}

/** Holds fresh credentials, secrets included, until a person hides them. */
export function holdCredentials(credentials: TemporaryCredentials): HeldCredentials {
  return {
    accessKeyId: credentials.accessKeyId,
    expiration: credentials.expiration,
    secrets: {
      secretAccessKey: credentials.secretAccessKey,
      sessionToken: credentials.sessionToken,
    },
  }
}

/** The same credentials without their secret parts. */
export function forgetSecrets(credentials: HeldCredentials): HeldCredentials {
  return { accessKeyId: credentials.accessKeyId, expiration: credentials.expiration }
}

/** The credentials as shell export lines, for pasting into a terminal. */
function exportLines(accessKeyId: string, secrets: Secrets): string {
  const lines = [
    `export AWS_ACCESS_KEY_ID=${accessKeyId}`,
    `export AWS_SECRET_ACCESS_KEY=${secrets.secretAccessKey}`,
    `export AWS_SESSION_TOKEN=${secrets.sessionToken}`,
  ]
  return `${lines.join("\n")}\n`
}

/**
 * Shows temporary credentials: the access key ID and expiry at once, the
 * secret access key and session token only after Reveal. Hide forgets them.
 */
export function CredentialsView({
  credentials,
  onHide,
}: {
  credentials: HeldCredentials
  /** Drops the secret parts from the page's state. */
  onHide: () => void
}) {
  const [revealed, setRevealed] = useState(false)
  const secrets = credentials.secrets

  async function onCopy() {
    if (!secrets) return
    try {
      await navigator.clipboard.writeText(exportLines(credentials.accessKeyId, secrets))
    } catch (err) {
      toast.error("Couldn't copy to the clipboard", { description: errorMessage(err) })
      return
    }
    toast.success("Copied as environment variables")
  }

  function onHideClick() {
    setRevealed(false)
    onHide()
  }

  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Access key ID</dt>
        <dd className="font-mono text-xs break-all">{credentials.accessKeyId}</dd>
        <dt className="text-muted-foreground">Expires</dt>
        <dd>{credentials.expiration ? formatDate(credentials.expiration) : "—"}</dd>
      </dl>
      {!secrets && (
        <p className="text-xs text-muted-foreground">
          The secret access key and session token were forgotten when you hid them; call again for
          new credentials.
        </p>
      )}
      {secrets && !revealed && (
        <div className="flex flex-col gap-2">
          <div>
            <Button variant="outline" onClick={() => setRevealed(true)}>
              <EyeIcon data-icon="inline-start" />
              Reveal secret access key and session token
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Hidden until you reveal them; hiding them again forgets them.
          </p>
        </div>
      )}
      {secrets && revealed && (
        <div className="flex flex-col gap-3">
          <Secret label="Secret access key" value={secrets.secretAccessKey} />
          <Secret label="Session token" value={secrets.sessionToken} />
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={onCopy}>
              <CopyIcon data-icon="inline-start" />
              Copy as environment variables
            </Button>
            <Button variant="outline" onClick={onHideClick}>
              <EyeOffIcon data-icon="inline-start" />
              Hide
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

/** One revealed secret, selectable for copying. */
function Secret({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm text-muted-foreground">{label}</span>
      <pre className="max-h-32 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs break-all whitespace-pre-wrap">
        {value}
      </pre>
    </div>
  )
}
