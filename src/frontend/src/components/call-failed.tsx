import type { ReactNode } from "react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { failureText } from "./call-failure"

/**
 * A call that failed, as every console shows it: what couldn't be done as the
 * title ("Couldn't list queues"), then why, in the instance's words, with a
 * 501 named as the instance not implementing the operation. A hint, when
 * given, says what the error means here.
 */
export function CallFailed({
  error,
  hint,
  children,
}: {
  error: unknown
  hint?: string
  /** The title: what couldn't be done. */
  children: ReactNode
}) {
  return (
    <Alert variant="destructive">
      <AlertTitle>{children}</AlertTitle>
      <AlertDescription>
        {failureText(error)}
        {hint && ` ${hint}`}
      </AlertDescription>
    </Alert>
  )
}
