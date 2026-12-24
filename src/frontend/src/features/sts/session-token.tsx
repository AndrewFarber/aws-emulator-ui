import { useState } from "react"
import { useGetSessionToken } from "@/api/sts/queries"
import type { RegionParams } from "@/api/types"
import { Button } from "@/components/ui/button"
import { CallError } from "./call-error"
import {
  CredentialsView,
  forgetSecrets,
  type HeldCredentials,
  holdCredentials,
} from "./credentials-view"
import { DurationField } from "./duration-field"
import {
  parseDuration,
  sessionTokenDefault,
  sessionTokenMaximum,
  shortestSession,
} from "./lifetimes"

/** Gets temporary credentials for the caller itself, with GetSessionToken. */
export function SessionToken({ where }: { where: RegionParams }) {
  const getToken = useGetSessionToken(where)
  const [duration, setDuration] = useState(String(sessionTokenDefault))
  // The credentials live here only, never in a query or mutation cache.
  const [credentials, setCredentials] = useState<HeldCredentials>()

  const durationSeconds = parseDuration(duration, shortestSession, sessionTokenMaximum)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (durationSeconds === undefined) return
    setCredentials(undefined)
    const result = await getToken.mutateAsync(durationSeconds).catch(() => undefined)
    if (!result) return
    setCredentials(holdCredentials(result))
    // Drops the result, secrets included, from the mutation; the error, if any, stays.
    getToken.reset()
  }

  function onHide() {
    if (credentials) setCredentials(forgetSecrets(credentials))
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          Credentials that speak for the same identity as the caller, for a limited time: for code
          that expects AWS_SESSION_TOKEN to be set. STS refuses it with session credentials.
        </p>
        <DurationField
          value={duration}
          onChange={setDuration}
          min={shortestSession}
          max={sessionTokenMaximum}
        />
        <div>
          <Button type="submit" disabled={durationSeconds === undefined || getToken.isPending}>
            {getToken.isPending ? "Getting…" : "Get session token"}
          </Button>
        </div>
      </form>
      {getToken.isError && (
        <CallError title="Couldn't get a session token" error={getToken.error} />
      )}
      {credentials && (
        <section aria-labelledby="token-title" className="flex flex-col gap-3 border-t pt-4">
          <h3 id="token-title" className="font-medium">
            Session credentials
          </h3>
          <CredentialsView
            key={credentials.accessKeyId}
            credentials={credentials}
            profile="emulator-ui-session"
            onHide={onHide}
          />
        </section>
      )}
    </div>
  )
}
