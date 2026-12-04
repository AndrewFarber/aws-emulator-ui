import { EngineError } from "@/api/client"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { errorMessage } from "@/lib/format"

/** What some of STS's error codes mean here, where the message alone says little. */
const errorHints: Record<string, string> = {
  AccessDenied:
    "The role's trust policy must let this account (or the caller) call sts:AssumeRole. Service-linked roles trust only their AWS service.",
  MalformedPolicyDocument: "The session policy isn't a valid policy document.",
  InvalidAuthorizationMessageException:
    "That isn't an encoded message this account's instance issued.",
}

/** The error the instance answered with, and what its code means when it says little. */
export function CallError({ title, error }: { title: string; error: unknown }) {
  const code = error instanceof EngineError ? error.code : undefined
  const hint = code ? errorHints[code] : undefined
  return (
    <Alert variant="destructive">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        {errorMessage(error)}
        {code && code !== errorMessage(error) && ` (${code})`}
        {hint && ` ${hint}`}
      </AlertDescription>
    </Alert>
  )
}
