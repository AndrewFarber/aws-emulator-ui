import { CopyIcon, EyeIcon, EyeOffIcon } from "lucide-react"
import { useState } from "react"

import type { TemporaryCredentials } from "@/api/sts/client"
import { useInstanceChoice } from "@/components/instance-provider"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { errorMessage, formatDate } from "@/lib/format"
import { exportLines, type InstanceEndpoint, profileBlock } from "./credentials"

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

/** The region the pasted lines use when the instance doesn't report one. */
const defaultRegion = "us-east-1"

/** Where pasted credentials should call: the chosen instance and region, with its CA. */
export function useInstanceEndpoint(): InstanceEndpoint | undefined {
  const { current, region } = useInstanceChoice()
  if (!current?.endpoint) return undefined
  return {
    endpoint: current.endpoint,
    caBundle: current.runDir ? `${current.runDir}/ca.pem` : undefined,
    region: region ?? defaultRegion,
  }
}

/**
 * Shows temporary credentials: the access key ID and expiry at once, the
 * secret access key and session token only after Reveal. Hide forgets them.
 */
export function CredentialsView({
  credentials,
  profile,
  onHide,
}: {
  credentials: HeldCredentials
  /** The profile name "Copy as profile" uses. */
  profile: string
  /** Drops the secret parts from the page's state. */
  onHide: () => void
}) {
  const [revealed, setRevealed] = useState(false)
  const instance = useInstanceEndpoint()
  const secrets = credentials.secrets

  async function copy(text: string, done: string) {
    try {
      await navigator.clipboard.writeText(text)
    } catch (err) {
      toast.error("Couldn't copy to the clipboard", { description: errorMessage(err) })
      return
    }
    toast.success(done)
  }

  function onCopyExports() {
    if (!secrets || !instance) return
    const keys = { accessKeyId: credentials.accessKeyId, ...secrets }
    void copy(exportLines(keys, instance), "Copied as environment variables")
  }

  function onCopyProfile() {
    if (!secrets || !instance) return
    const keys = { accessKeyId: credentials.accessKeyId, ...secrets }
    void copy(profileBlock(keys, instance, profile), `Copied as profile ${profile}`)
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
            <Button variant="outline" disabled={!instance} onClick={onCopyExports}>
              <CopyIcon data-icon="inline-start" />
              Copy as environment variables
            </Button>
            <Button variant="outline" disabled={!instance} onClick={onCopyProfile}>
              <CopyIcon data-icon="inline-start" />
              Copy as profile
            </Button>
            <Button variant="outline" onClick={onHideClick}>
              <EyeOffIcon data-icon="inline-start" />
              Hide
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Both include this instance&apos;s endpoint, region and CA certificate, so a shell or SDK
            using them calls the instance, not AWS.
          </p>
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
