import { Badge } from "@/components/ui/badge"

/** What each key usage lets a key do, in words. */
export const usageLabels: Record<string, string> = {
  ENCRYPT_DECRYPT: "Encrypt and decrypt",
  SIGN_VERIFY: "Sign and verify",
  GENERATE_VERIFY_MAC: "Generate and verify MACs",
  KEY_AGREEMENT: "Key agreement",
  ENCAPSULATE_DECAPSULATE: "Encapsulate and decapsulate",
}

/** A usage in words, or as AWS names it when it's one the UI doesn't know. */
export function usageLabel(usage: string): string {
  return usageLabels[usage] ?? usage
}

/** A key's state: Enabled stands out, PendingDeletion warns, the rest are muted. */
export function KeyStateBadge({ state }: { state: string }) {
  if (state === "Enabled") {
    return <Badge>Enabled</Badge>
  }
  if (state === "PendingDeletion") {
    return <Badge variant="destructive">Pending deletion</Badge>
  }
  return <Badge variant="secondary">{state}</Badge>
}
