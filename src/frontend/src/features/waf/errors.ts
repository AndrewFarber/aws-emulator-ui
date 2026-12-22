import { EngineError } from "@/api/client"
import { errorMessage } from "@/lib/format"

/**
 * A failed WAF change in words. A lost lock gets its own: each change reads
 * the resource's lock token just before it writes, so another change landed
 * in between, and trying again works on the resource as it is now.
 */
export function wafErrorMessage(err: unknown): string {
  if (err instanceof EngineError && err.code === "WAFOptimisticLockException") {
    return "Someone else changed this while it was being saved (WAFOptimisticLockException). Save again to apply your change to the latest version."
  }
  return errorMessage(err)
}
